{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Tenant.Db
  ( PlanDb,
    PlanOpenError (..),
    planConnection,
    withPlanDb,
    AccountDeletion (..),
    deleteAccount,
    deletedAccountDir,
    commitPlanDeletion,
  )
where

import Control.Exception (IOException, onException, try)
import Control.Monad (forM, forM_, void)
import Data.Int (Int64)
import Data.Text (Text)
import Data.IORef (newIORef, readIORef, writeIORef)
import Data.UUID.Types qualified as UUID
import Database.SQLite.Simple (Connection, withConnection)
import System.Directory (createDirectoryIfMissing, doesFileExist, removeFile, renameFile)
import System.FilePath ((<.>), (</>))
import Whorlytail.Accounts.Db (AccountsDb, WorkingResult (..), WriteEffect, commitWorkingCommand, planIsOwnedBy)
import Whorlytail.Accounts.Db qualified as Accounts
import Whorlytail.Accounts.Session (Session, sessionAccount)
import Whorlytail.Accounts.Types (AccountId (..), DeleteAccountRejection, PlanId (..), RowsDeleted, Username)
import Whorlytail.Sqlite (prepareConnection)
import Whorlytail.Tenant.Erasure (TenantDataOutcome, eraseSetAside, nothingSetAside, restoreDirectory, setDirectoryAside)
import Whorlytail.Tenant.Migrations (MigrationError, migrate)

newtype PlanDb = PlanDb {planConnection :: Connection}

data PlanOpenError
  = PlanNotFound PlanId
  | PlanMigrationFailed MigrationError
  deriving (Eq, Show)

-- A foreign plan and a missing plan look the same to the caller
withPlanDb :: AccountsDb -> FilePath -> Session -> PlanId -> (PlanDb -> IO a) -> IO (Either PlanOpenError a)
withPlanDb accounts tenantsDir session planId action = do
  let owner = sessionAccount session
  owned <- planIsOwnedBy accounts owner planId
  if not owned
    then pure (Left (PlanNotFound planId))
    else do
      createDirectoryIfMissing False (accountDir tenantsDir owner)
      withConnection (planPath tenantsDir owner planId) $ \conn -> do
        prepareConnection conn
        migrated <- migrate conn
        case migrated of
          Left err -> pure (Left (PlanMigrationFailed err))
          Right () -> Right <$> action (PlanDb conn)

-- The plan's database files move aside inside the transaction that deletes its row,
-- so a plan created again under the same id starts empty.
commitPlanDeletion ::
  AccountsDb ->
  FilePath ->
  AccountId ->
  PlanId ->
  Text ->
  Int64 ->
  (Connection -> IO (Either rejection WriteEffect)) ->
  IO (WorkingResult rejection)
commitPlanDeletion accounts tenantsDir owner planId key expected mutate = do
  setAside <- newIORef []
  let path = planPath tenantsDir owner planId
      files = [path, path <> "-wal", path <> "-shm"]
      aside file = file <> ".deleted"
      restore = readIORef setAside >>= mapM_ (\file -> renameFile (aside file) file)
      inTransaction conn = do
        result <- mutate conn
        case result of
          Left _ -> pure ()
          Right _ -> do
            present <- forM files $ \file -> (,) file <$> doesFileExist file
            forM_ [file | (file, True) <- present] $ \file -> do
              renameFile file (aside file)
              moved <- readIORef setAside
              writeIORef setAside (file : moved)
        pure result
  committed <- commitWorkingCommand accounts owner key expected inTransaction `onException` restore
  case committed of
    WorkingDone _ -> do
      moved <- readIORef setAside
      forM_ moved $ \file -> void (try @IOException (removeFile (aside file)))
    _ -> restore
  pure committed

accountDir :: FilePath -> AccountId -> FilePath
accountDir tenantsDir (AccountId accountId) = tenantsDir </> show accountId

planPath :: FilePath -> AccountId -> PlanId -> FilePath
planPath tenantsDir owner (PlanId uuid) = accountDir tenantsDir owner </> UUID.toString uuid <.> "sqlite"

-- Where an account's plan databases wait while the account is being deleted. A name that is not a number
-- cannot be another account's directory.
deletedAccountDir :: FilePath -> AccountId -> FilePath
deletedAccountDir tenantsDir (AccountId accountId) = tenantsDir </> ("deleted-" <> show accountId)

data AccountDeletion = AccountDeletion
  { rowsDeleted :: RowsDeleted,
    tenantData :: TenantDataOutcome
  }
  deriving (Show)

-- Hard-deletes an account: its rows, and its plan databases. The rows go in one transaction in which the
-- plan databases are set aside by a rename, so if either step fails, neither has happened. The set-aside data is
-- erased after the commit; if that fails the account is still gone and the outcome says where the data is.
deleteAccount :: AccountsDb -> FilePath -> Username -> IO (Either DeleteAccountRejection AccountDeletion)
deleteAccount accounts tenantsDir name = do
  setAside <- newIORef nothingSetAside
  let setAsideInTransaction account = setDirectoryAside (accountDir tenantsDir account) (deletedAccountDir tenantsDir account) >>= writeIORef setAside
      undoSettingAside = readIORef setAside >>= restoreDirectory
  deleted <- Accounts.deleteAccount accounts name setAsideInTransaction `onException` undoSettingAside
  case deleted of
    Left rejection -> pure (Left rejection)
    Right (rows, ()) -> do
      outcome <- readIORef setAside >>= eraseSetAside
      pure (Right (AccountDeletion rows outcome))
