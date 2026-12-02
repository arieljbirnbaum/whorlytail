{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Tenant.Migrations
  ( MigrationError (..),
    migrate,
  )
where

import Control.Monad (forM_)
import Data.Text qualified as Text
import Database.SQLite.Simple (Connection, Only (..), Query (..), execute_, query_, withImmediateTransaction)

data MigrationError = SchemaNewerThanServer
  { foundVersion :: Int,
    knownVersion :: Int
  }
  deriving (Eq, Show)

migrations :: [[Query]]
migrations =
  [ [ "CREATE TABLE goals (\
      \  id INTEGER PRIMARY KEY,\
      \  title TEXT NOT NULL,\
      \  description TEXT NOT NULL,\
      \  state TEXT NOT NULL CHECK (state IN ('needsAction', 'inProgress', 'completed', 'cancelled')))",
      "CREATE TABLE blocks (\
      \  blocker INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,\
      \  blocked INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,\
      \  PRIMARY KEY (blocker, blocked))",
      "CREATE TABLE parents (\
      \  child INTEGER PRIMARY KEY,\
      \  parent INTEGER NOT NULL,\
      \  FOREIGN KEY (child, parent) REFERENCES blocks(blocker, blocked) ON DELETE CASCADE)"
    ]
  ]

migrate :: Connection -> IO (Either MigrationError ())
migrate conn = withImmediateTransaction conn $ do
  found <- schemaVersion conn
  let known = length migrations
  if found > known
    then pure (Left (SchemaNewerThanServer found known))
    else do
      forM_ (drop found (zip [1 ..] migrations)) $ \(version, statements) -> do
        mapM_ (execute_ conn) statements
        execute_ conn (Query ("PRAGMA user_version = " <> Text.pack (show (version :: Int))))
      pure (Right ())

schemaVersion :: Connection -> IO Int
schemaVersion conn = do
  rows <- query_ conn "PRAGMA user_version"
  pure $ case rows of
    [Only version] -> version
    _ -> 0
