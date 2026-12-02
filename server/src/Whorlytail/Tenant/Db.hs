{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Tenant.Db
  ( PlanDb,
    PlanOpenError (..),
    planConnection,
    withPlanDb,
  )
where

import Data.UUID.Types qualified as UUID
import Database.SQLite.Simple (Connection, execute_, withConnection)
import System.Directory (createDirectoryIfMissing)
import System.FilePath ((<.>), (</>))
import Whorlytail.Accounts.Db (AccountsDb, planIsOwnedBy)
import Whorlytail.Accounts.Session (Session, sessionAccount)
import Whorlytail.Accounts.Types (AccountId (..), PlanId (..))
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
        execute_ conn "PRAGMA foreign_keys = ON"
        migrated <- migrate conn
        case migrated of
          Left err -> pure (Left (PlanMigrationFailed err))
          Right () -> Right <$> action (PlanDb conn)

accountDir :: FilePath -> AccountId -> FilePath
accountDir tenantsDir (AccountId accountId) = tenantsDir </> show accountId

planPath :: FilePath -> AccountId -> PlanId -> FilePath
planPath tenantsDir owner (PlanId uuid) = accountDir tenantsDir owner </> UUID.toString uuid <.> "sqlite"
