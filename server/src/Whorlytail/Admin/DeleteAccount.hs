module Whorlytail.Admin.DeleteAccount
  ( AccountDeletion (..),
    deleteAccount,
  )
where

import Control.Exception (onException)
import Data.IORef (newIORef, readIORef, writeIORef)
import Whorlytail.Accounts.Db (AccountsDb)
import Whorlytail.Accounts.Db qualified as Accounts
import Whorlytail.Accounts.Types (DeleteAccountRejection, RowsDeleted, Username)
import Whorlytail.Tenant.Erasure (TenantDataOutcome, eraseTenantData, nothingSetAside, restoreTenantData, setTenantDataAside)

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
  let setAsideInTransaction account = setTenantDataAside tenantsDir account >>= writeIORef setAside
      undoSettingAside = readIORef setAside >>= restoreTenantData
  deleted <- Accounts.deleteAccount accounts name setAsideInTransaction `onException` undoSettingAside
  case deleted of
    Left rejection -> pure (Left rejection)
    Right (rows, ()) -> do
      outcome <- readIORef setAside >>= eraseTenantData
      pure (Right (AccountDeletion rows outcome))
