{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Tenant.Db
  ( TenantDb,
    TenantOpenError (..),
    tenantConnection,
    withTenantDb,
  )
where

import Database.SQLite.Simple (Connection, execute_, withConnection)
import System.FilePath ((<.>), (</>))
import Whorlytail.Accounts.Session (Session, sessionAccount)
import Whorlytail.Accounts.Types (AccountId (..))
import Whorlytail.Tenant.Migrations (MigrationError, migrate)

newtype TenantDb = TenantDb {tenantConnection :: Connection}

newtype TenantOpenError = TenantMigrationFailed MigrationError
  deriving (Eq, Show)

withTenantDb :: FilePath -> Session -> (TenantDb -> IO a) -> IO (Either TenantOpenError a)
withTenantDb tenantsDir session action =
  withConnection (tenantPath tenantsDir (sessionAccount session)) $ \conn -> do
    execute_ conn "PRAGMA foreign_keys = ON"
    migrated <- migrate conn
    case migrated of
      Left err -> pure (Left (TenantMigrationFailed err))
      Right () -> Right <$> action (TenantDb conn)

tenantPath :: FilePath -> AccountId -> FilePath
tenantPath tenantsDir (AccountId accountId) = tenantsDir </> show accountId <.> "sqlite"
