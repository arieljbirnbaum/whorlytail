{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Tenant.Db
  ( PlanDb,
    PlanOpenError (..),
    planConnection,
    withPlanDb,
    removeDeletedPlans,
    AccountDeletion (..),
    deleteAccount,
    deletedAccountDir,
  )
where

import Control.Exception (IOException, onException, try)
import Control.Monad (forM_, void)
import Data.IORef (newIORef, readIORef, writeIORef)
import Data.List (isSuffixOf, stripPrefix)
import Data.Text qualified as Text
import Data.UUID.Types qualified as UUID
import Database.SQLite.Simple (Connection, withConnection)
import System.Directory (createDirectoryIfMissing, listDirectory, removeFile)
import System.FilePath ((<.>), (</>))
import Whorlytail.Accounts.Db (AccountsDb, planStorage, planStorages)
import Whorlytail.Accounts.Db qualified as Accounts
import Whorlytail.Accounts.Session (Session, sessionAccount)
import Whorlytail.Accounts.Types (AccountId (..), DeleteAccountRejection, PlanId (..), PlanStorage (..), RowsDeleted, Username)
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
  storage <- planStorage accounts owner planId
  case storage of
    Nothing -> pure (Left (PlanNotFound planId))
    Just found -> do
      createDirectoryIfMissing False (accountDir tenantsDir owner)
      withConnection (accountDir tenantsDir owner </> planFile found) $ \conn -> do
        prepareConnection conn
        migrated <- migrate conn
        case migrated of
          Left err -> pure (Left (PlanMigrationFailed err))
          Right () -> Right <$> action (PlanDb conn)

-- Removes the database files that no plan of the account names. The files are listed before the plans
-- are read, so a plan created meanwhile keeps its file.
removeDeletedPlans :: AccountsDb -> FilePath -> AccountId -> IO ()
removeDeletedPlans accounts tenantsDir owner = do
  let dir = accountDir tenantsDir owner
  listed <- try @IOException (listDirectory dir)
  let files = either (const []) id listed
  live <- map planFile <$> planStorages accounts owner
  forM_ [file | file <- files, isOrphan live file] $ \file ->
    void (try @IOException (removeFile (dir </> file)))
  where
    isOrphan live file = case databaseOf file of
      Just database -> database `notElem` live
      Nothing -> False
    databaseOf file = case [database | suffix <- ["-wal", "-shm", "-journal", ""], Just database <- [withoutSuffix suffix file], ".sqlite" `isSuffixOf` database] of
      database : _ -> Just database
      [] -> Nothing
    withoutSuffix suffix file = reverse <$> stripPrefix (reverse suffix) (reverse file)

accountDir :: FilePath -> AccountId -> FilePath
accountDir tenantsDir (AccountId accountId) = tenantsDir </> show accountId

planFile :: PlanStorage -> FilePath
planFile (PlanStorage (PlanId uuid) generation) = name <.> "sqlite"
  where
    name = case generation of
      Nothing -> UUID.toString uuid
      Just chosen -> UUID.toString uuid <> "-" <> Text.unpack chosen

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
