{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Accounts.Migrations
  ( MigrationError (..),
    migrate,
  )
where

import Data.Text qualified as Text
import Database.SQLite.Simple (Connection, Only (..), Query (..), execute_, query_, withImmediateTransaction)

data MigrationError
  = SchemaNewerThanServer
      { foundVersion :: Int,
        knownVersion :: Int
      }
  | -- Accounts made before zones existed have no zone to carry over, and none is invented for them
    AccountsWithoutTimeZone Int
  deriving (Eq, Show)

data Migration = Migration
  { precondition :: Connection -> IO (Either MigrationError ()),
    statements :: [Query]
  }

unconditionally :: [Query] -> Migration
unconditionally = Migration (const (pure (Right ())))

migrations :: [Migration]
migrations =
  [ -- The schema as it was before versions were recorded. IF NOT EXISTS adopts a database that already has it.
    unconditionally
      [ "CREATE TABLE IF NOT EXISTS accounts (\
        \  id INTEGER PRIMARY KEY,\
        \  username TEXT NOT NULL UNIQUE,\
        \  argon2_iterations INTEGER NOT NULL,\
        \  argon2_memory_kib INTEGER NOT NULL,\
        \  argon2_parallelism INTEGER NOT NULL,\
        \  salt BLOB NOT NULL,\
        \  digest BLOB NOT NULL,\
        \  created_at TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS invites (\
        \  code_hash BLOB PRIMARY KEY,\
        \  created_at TEXT NOT NULL,\
        \  redeemed_by INTEGER REFERENCES accounts(id))",
        "CREATE TABLE IF NOT EXISTS sessions (\
        \  token_hash BLOB PRIMARY KEY,\
        \  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,\
        \  created_at TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS plans (\
        \  id BLOB PRIMARY KEY CHECK (length(id) = 16),\
        \  account_id INTEGER NOT NULL REFERENCES accounts(id),\
        \  name TEXT NOT NULL,\
        \  created_at TEXT NOT NULL)"
      ],
    -- Every account has a zone, so there is no column default. SQLite cannot add a NOT NULL column
    -- without one, so the table is rebuilt; this is only possible while there are no accounts.
    Migration
      { precondition = refuseExistingAccounts,
        statements =
          [ "CREATE TABLE accounts_with_zone (\
            \  id INTEGER PRIMARY KEY,\
            \  username TEXT NOT NULL UNIQUE,\
            \  argon2_iterations INTEGER NOT NULL,\
            \  argon2_memory_kib INTEGER NOT NULL,\
            \  argon2_parallelism INTEGER NOT NULL,\
            \  salt BLOB NOT NULL,\
            \  digest BLOB NOT NULL,\
            \  created_at TEXT NOT NULL,\
            \  time_zone TEXT NOT NULL)",
            "DROP TABLE accounts",
            "ALTER TABLE accounts_with_zone RENAME TO accounts",
            "ALTER TABLE plans ADD COLUMN time_zone TEXT"
          ]
      },
    -- Sessions record when they started and were last used, as whole seconds since the epoch.
    -- Sessions from before were only stamped with their start, which stands in for the last use.
    unconditionally
      [ "CREATE TABLE sessions_with_times (\
        \  token_hash BLOB PRIMARY KEY,\
        \  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,\
        \  created_at INTEGER NOT NULL,\
        \  last_seen INTEGER NOT NULL)",
        "INSERT INTO sessions_with_times (token_hash, account_id, created_at, last_seen) \
        \SELECT token_hash, account_id, CAST(strftime('%s', created_at) AS INTEGER), CAST(strftime('%s', created_at) AS INTEGER) \
        \FROM sessions",
        "DROP TABLE sessions",
        "ALTER TABLE sessions_with_times RENAME TO sessions",
        "CREATE INDEX sessions_by_account ON sessions (account_id)"
      ],
    -- Existing accounts are revision 0: no client has been given a version yet.
    unconditionally
      [ "ALTER TABLE accounts ADD COLUMN revision INTEGER NOT NULL DEFAULT 0",
        "CREATE TABLE command_receipts (\
        \  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,\
        \  idempotency_key TEXT NOT NULL,\
        \  revision INTEGER NOT NULL,\
        \  PRIMARY KEY (account_id, idempotency_key))"
      ],
    -- Verified email for self-serve password reset, plus one-time tokens for verify and reset.
    unconditionally
      [ "ALTER TABLE accounts ADD COLUMN email TEXT",
        "ALTER TABLE accounts ADD COLUMN email_verified_at INTEGER",
        "CREATE UNIQUE INDEX accounts_verified_email ON accounts (email) \
        \WHERE email IS NOT NULL AND email_verified_at IS NOT NULL",
        "CREATE TABLE email_verifications (\
        \  token_hash BLOB PRIMARY KEY,\
        \  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,\
        \  email TEXT NOT NULL,\
        \  created_at INTEGER NOT NULL,\
        \  expires_at INTEGER NOT NULL)",
        "CREATE INDEX email_verifications_by_account ON email_verifications (account_id)",
        "CREATE TABLE password_resets (\
        \  token_hash BLOB PRIMARY KEY,\
        \  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,\
        \  created_at INTEGER NOT NULL,\
        \  expires_at INTEGER NOT NULL)",
        "CREATE INDEX password_resets_by_account ON password_resets (account_id)"
      ],
    -- A plan's database file is named after its generation, so a plan created again under the same id
    -- never opens the files of the one before. Plans from before have no generation and keep their name.
    unconditionally
      [ "ALTER TABLE plans ADD COLUMN accent TEXT \
        \CHECK (accent IN ('teal', 'emerald', 'cobalt', 'plum', 'berry', 'amber', 'terracotta', 'slate'))",
        "ALTER TABLE plans ADD COLUMN generation TEXT CHECK (length(generation) = 32)"
      ]
  ]

refuseExistingAccounts :: Connection -> IO (Either MigrationError ())
refuseExistingAccounts conn = do
  rows <- query_ conn "SELECT COUNT(*) FROM accounts"
  pure $ case rows of
    [Only existing] | existing > 0 -> Left (AccountsWithoutTimeZone existing)
    _ -> Right ()

migrate :: Connection -> IO (Either MigrationError ())
migrate conn = withImmediateTransaction conn $ do
  found <- schemaVersion conn
  let known = length migrations
  if found > known
    then pure (Left (SchemaNewerThanServer found known))
    else applyFrom found
  where
    applyFrom found = go (drop found (zip [1 ..] migrations))
    go [] = pure (Right ())
    go ((version, migration) : later) = do
      allowed <- precondition migration conn
      case allowed of
        Left refusal -> pure (Left refusal)
        Right () -> do
          mapM_ (execute_ conn) (statements migration)
          execute_ conn (Query ("PRAGMA user_version = " <> Text.pack (show (version :: Int))))
          go later

schemaVersion :: Connection -> IO Int
schemaVersion conn = do
  rows <- query_ conn "PRAGMA user_version"
  pure $ case rows of
    [Only version] -> version
    _ -> 0
