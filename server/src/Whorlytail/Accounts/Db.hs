{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Accounts.Db
  ( AccountsDb,
    openAccountsDb,
    insertInvite,
    redeemInvite,
    lookupCredentials,
    insertSession,
    lookupSession,
    deleteSession,
  )
where

import Data.Int (Int64)
import Data.Word (Word32)
import Database.SQLite.Simple
  ( Connection,
    Only (..),
    execute,
    execute_,
    lastInsertRowId,
    query,
    withConnection,
    withImmediateTransaction,
  )
import Whorlytail.Accounts.Types

newtype AccountsDb = AccountsDb FilePath

openAccountsDb :: FilePath -> IO AccountsDb
openAccountsDb path = do
  withConnection path createSchema
  pure (AccountsDb path)

withAccounts :: AccountsDb -> (Connection -> IO a) -> IO a
withAccounts (AccountsDb path) action =
  withConnection path $ \conn -> do
    execute_ conn "PRAGMA foreign_keys = ON"
    action conn

createSchema :: Connection -> IO ()
createSchema conn = do
  execute_ conn "PRAGMA journal_mode = WAL"
  execute_
    conn
    "CREATE TABLE IF NOT EXISTS accounts (\
    \  id INTEGER PRIMARY KEY,\
    \  username TEXT NOT NULL UNIQUE,\
    \  argon2_iterations INTEGER NOT NULL,\
    \  argon2_memory_kib INTEGER NOT NULL,\
    \  argon2_parallelism INTEGER NOT NULL,\
    \  salt BLOB NOT NULL,\
    \  digest BLOB NOT NULL,\
    \  created_at TEXT NOT NULL)"
  execute_
    conn
    "CREATE TABLE IF NOT EXISTS invites (\
    \  code_hash BLOB PRIMARY KEY,\
    \  created_at TEXT NOT NULL,\
    \  redeemed_by INTEGER REFERENCES accounts(id))"
  execute_
    conn
    "CREATE TABLE IF NOT EXISTS sessions (\
    \  token_hash BLOB PRIMARY KEY,\
    \  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,\
    \  created_at TEXT NOT NULL)"

insertInvite :: AccountsDb -> TokenHash -> IO ()
insertInvite db (TokenHash codeHash) =
  withAccounts db $ \conn ->
    execute conn "INSERT INTO invites (code_hash, created_at) VALUES (?, datetime('now'))" (Only codeHash)

redeemInvite :: AccountsDb -> TokenHash -> Username -> PasswordHash -> IO (Either SignUpRejection AccountId)
redeemInvite db (TokenHash codeHash) (Username name) passwordHash =
  withAccounts db $ \conn -> withImmediateTransaction conn $ do
    openInvites <- query conn "SELECT 1 FROM invites WHERE code_hash = ? AND redeemed_by IS NULL" (Only codeHash)
    sameName <- query conn "SELECT 1 FROM accounts WHERE username = ?" (Only name)
    case (openInvites :: [Only Int64], sameName :: [Only Int64]) of
      ([], _) -> pure (Left InviteInvalid)
      (_, _ : _) -> pure (Left UsernameTaken)
      (_ : _, []) -> do
        let Argon2Cost {iterations, memoryKiB, parallelism} = cost passwordHash
        execute
          conn
          "INSERT INTO accounts \
          \(username, argon2_iterations, argon2_memory_kib, argon2_parallelism, salt, digest, created_at) \
          \VALUES (?, ?, ?, ?, ?, ?, datetime('now'))"
          (name, toInt64 iterations, toInt64 memoryKiB, toInt64 parallelism, salt passwordHash, digest passwordHash)
        accountId <- lastInsertRowId conn
        execute conn "UPDATE invites SET redeemed_by = ? WHERE code_hash = ?" (accountId, codeHash)
        pure (Right (AccountId accountId))
  where
    toInt64 = fromIntegral :: Word32 -> Int64

lookupCredentials :: AccountsDb -> Username -> IO (Maybe (AccountId, PasswordHash))
lookupCredentials db (Username name) =
  withAccounts db $ \conn -> do
    rows <-
      query
        conn
        "SELECT id, argon2_iterations, argon2_memory_kib, argon2_parallelism, salt, digest \
        \FROM accounts WHERE username = ?"
        (Only name)
    pure $ case rows of
      [(accountId, iterations, memoryKiB, parallelism, saltValue, digestValue)] ->
        Just
          ( AccountId accountId,
            PasswordHash
              { cost =
                  Argon2Cost
                    { iterations = fromInt64 iterations,
                      memoryKiB = fromInt64 memoryKiB,
                      parallelism = fromInt64 parallelism
                    },
                salt = saltValue,
                digest = digestValue
              }
          )
      _ -> Nothing
  where
    fromInt64 = fromIntegral :: Int64 -> Word32

insertSession :: AccountsDb -> TokenHash -> AccountId -> IO ()
insertSession db (TokenHash tokenHash) (AccountId accountId) =
  withAccounts db $ \conn ->
    execute conn "INSERT INTO sessions (token_hash, account_id, created_at) VALUES (?, ?, datetime('now'))" (tokenHash, accountId)

lookupSession :: AccountsDb -> TokenHash -> IO (Maybe AccountId)
lookupSession db (TokenHash tokenHash) =
  withAccounts db $ \conn -> do
    rows <- query conn "SELECT account_id FROM sessions WHERE token_hash = ?" (Only tokenHash)
    pure $ case rows of
      [Only accountId] -> Just (AccountId accountId)
      _ -> Nothing

deleteSession :: AccountsDb -> TokenHash -> IO ()
deleteSession db (TokenHash tokenHash) =
  withAccounts db $ \conn ->
    execute conn "DELETE FROM sessions WHERE token_hash = ?" (Only tokenHash)
