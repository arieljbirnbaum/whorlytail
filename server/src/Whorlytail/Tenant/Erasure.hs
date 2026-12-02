-- Removing an account's plan databases. They are first set aside by a rename, which is atomic and can be
-- undone, and only erased once the account's rows are really gone.
module Whorlytail.Tenant.Erasure
  ( SetAside,
    TenantDataOutcome (..),
    nothingSetAside,
    setAsidePath,
    setTenantDataAside,
    restoreTenantData,
    eraseTenantData,
  )
where

import Control.Exception (IOException, try)
import Control.Monad (when)
import System.Directory (doesDirectoryExist, doesPathExist, removeDirectoryRecursive, renameDirectory)
import System.FilePath ((</>))
import Whorlytail.Accounts.Types (AccountId (..))

data SetAside
  = NothingToSetAside
  | SetAside
      { originalDir :: FilePath,
        asideDir :: FilePath
      }

data TenantDataOutcome
  = NoTenantData
  | TenantDataRemoved
  | -- The account is deleted but its data could not be removed; it is at this path
    TenantDataLeftBehind FilePath IOException
  deriving (Eq, Show)

nothingSetAside :: SetAside
nothingSetAside = NothingToSetAside

-- An account's plan databases are in a directory named by its id, so a name that is not a number
-- cannot be another account's
setAsidePath :: FilePath -> AccountId -> FilePath
setAsidePath tenantsDir (AccountId accountId) = tenantsDir </> ("deleted-" <> show accountId)

setTenantDataAside :: FilePath -> AccountId -> IO SetAside
setTenantDataAside tenantsDir account@(AccountId accountId) = do
  let original = tenantsDir </> show accountId
      aside = setAsidePath tenantsDir account
  present <- doesDirectoryExist original
  if not present
    then pure NothingToSetAside
    else do
      occupied <- doesPathExist aside
      when occupied (ioError (userError ("cannot set tenant data aside: " <> aside <> " exists already")))
      renameDirectory original aside
      pure (SetAside original aside)

restoreTenantData :: SetAside -> IO ()
restoreTenantData NothingToSetAside = pure ()
restoreTenantData SetAside {originalDir, asideDir} = renameDirectory asideDir originalDir

eraseTenantData :: SetAside -> IO TenantDataOutcome
eraseTenantData NothingToSetAside = pure NoTenantData
eraseTenantData SetAside {asideDir} = do
  removed <- try (removeDirectoryRecursive asideDir)
  pure (either (TenantDataLeftBehind asideDir) (const TenantDataRemoved) removed)
