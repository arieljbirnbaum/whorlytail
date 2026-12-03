-- Removing a directory of plan databases in two steps: it is first set aside by a rename, which is
-- atomic and can be undone, and only erased once whatever depends on it has gone through.
module Whorlytail.Tenant.Erasure
  ( SetAside,
    TenantDataOutcome (..),
    nothingSetAside,
    setDirectoryAside,
    restoreDirectory,
    eraseSetAside,
  )
where

import Control.Exception (IOException, try)
import Control.Monad (when)
import System.Directory (doesDirectoryExist, doesPathExist, removeDirectoryRecursive, renameDirectory)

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

-- setDirectoryAside original aside: moves the directory, if there is one, to a name that is free
setDirectoryAside :: FilePath -> FilePath -> IO SetAside
setDirectoryAside original aside = do
  present <- doesDirectoryExist original
  if not present
    then pure NothingToSetAside
    else do
      occupied <- doesPathExist aside
      when occupied (ioError (userError ("cannot set tenant data aside: " <> aside <> " exists already")))
      renameDirectory original aside
      pure (SetAside original aside)

restoreDirectory :: SetAside -> IO ()
restoreDirectory NothingToSetAside = pure ()
restoreDirectory SetAside {originalDir, asideDir} = renameDirectory asideDir originalDir

eraseSetAside :: SetAside -> IO TenantDataOutcome
eraseSetAside NothingToSetAside = pure NoTenantData
eraseSetAside SetAside {asideDir} = do
  removed <- try (removeDirectoryRecursive asideDir)
  pure (either (TenantDataLeftBehind asideDir) (const TenantDataRemoved) removed)
