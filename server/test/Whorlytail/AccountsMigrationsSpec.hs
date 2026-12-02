{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.AccountsMigrationsSpec (tests) where

import Control.Exception (SomeException, try)
import Data.Text (Text)
import Database.SQLite.Simple (Connection, Only (..), Query, execute_, query_, withConnection)
import System.FilePath ((</>))
import System.IO.Temp (withSystemTempDirectory)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Whorlytail.Accounts.Db (OpenError (..), openAccountsDb)
import Whorlytail.Accounts.Migrations (MigrationError (..))

tests :: TestTree
tests =
  testGroup
    "Accounts migrations"
    [ testCase "a new database gets the current schema" freshDatabase,
      testCase "a database from before versions and zones, with no accounts, is upgraded" legacyEmptyDatabase,
      testCase "a legacy database with an account is refused and left as it was" legacyDatabaseWithAccount,
      testCase "sessions from before last-use times are carried over, stamped with their start" sessionsKeepTheirStart,
      testCase "a database from a newer server is refused" newerDatabase,
      testCase "opening an up-to-date database again changes nothing" reopened
    ]

currentVersion :: Int
currentVersion = 3

-- The tables as they were before schema versions were recorded
legacySchema :: [Query]
legacySchema =
  [ "CREATE TABLE accounts (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, argon2_iterations INTEGER NOT NULL, argon2_memory_kib INTEGER NOT NULL, argon2_parallelism INTEGER NOT NULL, salt BLOB NOT NULL, digest BLOB NOT NULL, created_at TEXT NOT NULL)",
    "CREATE TABLE invites (code_hash BLOB PRIMARY KEY, created_at TEXT NOT NULL, redeemed_by INTEGER REFERENCES accounts(id))",
    "CREATE TABLE sessions (token_hash BLOB PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, created_at TEXT NOT NULL)",
    "CREATE TABLE plans (id BLOB PRIMARY KEY CHECK (length(id) = 16), account_id INTEGER NOT NULL REFERENCES accounts(id), name TEXT NOT NULL, created_at TEXT NOT NULL)"
  ]

legacyAccount :: Query
legacyAccount = "INSERT INTO accounts VALUES (1, 'ada', 3, 65536, 1, x'00', x'00', '2026-01-01 00:00:00')"

withDatabase :: [Query] -> (FilePath -> IO a) -> IO a
withDatabase setup action = withSystemTempDirectory "whorlytail-accounts" $ \dir -> do
  let path = dir </> "accounts.sqlite"
  withConnection path $ \conn -> mapM_ (execute_ conn) setup
  action path

userVersion :: Connection -> IO Int
userVersion conn = do
  rows <- query_ conn "PRAGMA user_version"
  case rows of
    [Only version] -> pure version
    _ -> assertFailure "no user_version"

countOf :: Connection -> Query -> IO Int
countOf conn statement = do
  rows <- query_ conn statement
  case rows of
    [Only count] -> pure count
    _ -> assertFailure "no count"

refusal :: Either OpenError a -> Maybe OpenError
refusal = either Just (const Nothing)

opens :: FilePath -> IO ()
opens path = openAccountsDb path >>= either (assertFailure . show) (const (pure ()))

-- time_zone is NOT NULL with no default, so an account cannot be inserted without one
rejectsZonelessAccount :: Connection -> IO ()
rejectsZonelessAccount conn = do
  inserted <-
    try
      ( execute_
          conn
          "INSERT INTO accounts (username, argon2_iterations, argon2_memory_kib, argon2_parallelism, salt, digest, created_at) VALUES ('bob', 3, 65536, 1, x'00', x'00', '2026-01-01 00:00:00')"
      )
  assertBool "an account without a zone must be refused" (either (const True :: SomeException -> Bool) (const False) inserted)

freshDatabase :: IO ()
freshDatabase = withDatabase [] $ \path -> do
  opens path
  withConnection path $ \conn -> do
    userVersion conn >>= (@?= currentVersion)
    rejectsZonelessAccount conn
    countOf conn "SELECT COUNT(*) FROM pragma_table_info('plans') WHERE name = 'time_zone'" >>= (@?= 1)

legacyEmptyDatabase :: IO ()
legacyEmptyDatabase = withDatabase legacySchema $ \path -> do
  opens path
  withConnection path $ \conn -> do
    userVersion conn >>= (@?= currentVersion)
    rejectsZonelessAccount conn
    countOf conn "SELECT COUNT(*) FROM pragma_table_info('plans') WHERE name = 'time_zone'" >>= (@?= 1)

legacyDatabaseWithAccount :: IO ()
legacyDatabaseWithAccount = withDatabase (legacySchema <> [legacyAccount]) $ \path -> do
  opened <- openAccountsDb path
  refusal opened @?= Just (MigrationFailed (AccountsWithoutTimeZone 1))
  withConnection path $ \conn -> do
    countOf conn "SELECT COUNT(*) FROM accounts" >>= (@?= 1)
    countOf conn "SELECT COUNT(*) FROM pragma_table_info('accounts') WHERE name = 'time_zone'" >>= (@?= 0)

newerDatabase :: IO ()
newerDatabase = withDatabase ["PRAGMA user_version = 99"] $ \path -> do
  opened <- openAccountsDb path
  refusal opened @?= Just (MigrationFailed (SchemaNewerThanServer 99 currentVersion))

reopened :: IO ()
reopened = withDatabase [] $ \path -> do
  opens path
  opens path
  withConnection path $ \conn -> userVersion conn >>= (@?= currentVersion)

-- The schema as it was at version 2: an account with a zone, and sessions stamped only with their start
sessionsKeepTheirStart :: IO ()
sessionsKeepTheirStart = withDatabase (legacySchema <> versionTwo) $ \path -> do
  opens path
  withConnection path $ \conn -> do
    userVersion conn >>= (@?= currentVersion)
    rows <- query_ conn "SELECT hex(token_hash), account_id, created_at, last_seen FROM sessions"
    rows @?= [("AB" :: Text, 1 :: Int, 1767225600 :: Int, 1767225600 :: Int)]
    countOf conn "SELECT COUNT(*) FROM accounts" >>= (@?= 1)
  where
    versionTwo =
      [ "DROP TABLE accounts",
        "CREATE TABLE accounts (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, argon2_iterations INTEGER NOT NULL, argon2_memory_kib INTEGER NOT NULL, argon2_parallelism INTEGER NOT NULL, salt BLOB NOT NULL, digest BLOB NOT NULL, created_at TEXT NOT NULL, time_zone TEXT NOT NULL)",
        "ALTER TABLE plans ADD COLUMN time_zone TEXT",
        "INSERT INTO accounts VALUES (1, 'ada', 3, 65536, 1, x'00', x'00', '2026-01-01 00:00:00', 'Europe/Berlin')",
        "INSERT INTO sessions VALUES (x'AB', 1, '2026-01-01 00:00:00')",
        "PRAGMA user_version = 2"
      ]
