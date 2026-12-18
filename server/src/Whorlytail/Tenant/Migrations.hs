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
  [ [ "CREATE TABLE command_log (\
      \  sequence INTEGER PRIMARY KEY AUTOINCREMENT,\
      \  recorded_at TEXT NOT NULL,\
      \  command TEXT NOT NULL)",
      "CREATE TRIGGER command_log_no_update BEFORE UPDATE ON command_log \
      \BEGIN SELECT RAISE(ABORT, 'command_log is append-only'); END",
      "CREATE TRIGGER command_log_no_delete BEFORE DELETE ON command_log \
      \BEGIN SELECT RAISE(ABORT, 'command_log is append-only'); END"
    ],
    [ "CREATE TABLE snapshots (\
      \  last_sequence INTEGER PRIMARY KEY REFERENCES command_log(sequence),\
      \  created_at TEXT NOT NULL,\
      \  plan TEXT NOT NULL)"
    ],
    ["ALTER TABLE snapshots RENAME COLUMN plan TO backlog"],
    [ "ALTER TABLE command_log ADD COLUMN idempotency_key TEXT",
      "CREATE UNIQUE INDEX command_log_idempotency_key ON command_log(idempotency_key) WHERE idempotency_key IS NOT NULL"
    ]
  ]

migrate :: Connection -> IO (Either MigrationError ())
migrate conn = do
  found <- schemaVersion conn
  let known = length migrations
  if found > known
    then pure (Left (SchemaNewerThanServer found known))
    else if found == known
      then pure (Right ())
      else withImmediateTransaction conn $ do
        foundAgain <- schemaVersion conn
        if foundAgain > known
          then pure (Left (SchemaNewerThanServer foundAgain known))
          else do
            forM_ (drop foundAgain (zip [1 ..] migrations)) $ \(version, statements) -> do
              mapM_ (execute_ conn) statements
              execute_ conn (Query ("PRAGMA user_version = " <> Text.pack (show (version :: Int))))
            pure (Right ())

schemaVersion :: Connection -> IO Int
schemaVersion conn = do
  rows <- query_ conn "PRAGMA user_version"
  pure $ case rows of
    [Only version] -> version
    _ -> 0
