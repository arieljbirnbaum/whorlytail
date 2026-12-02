{-# LANGUAGE GADTs #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Tenant.BacklogStore
  ( SequenceNumber (..),
    LoadError (..),
    SnapshotError (..),
    LoadedBacklog (..),
    snapshotInterval,
    loadBacklog,
    executeCommand,
  )
where

import Control.Monad (foldM, when)
import Data.Aeson (Value, eitherDecodeStrict, encode)
import Data.Bifunctor (first)
import Data.ByteString.Lazy qualified as LazyByteString
import Data.Int (Int64)
import Data.Text (Text)
import Data.Text.Encoding (decodeUtf8, encodeUtf8)
import Database.SQLite.Simple
  ( Connection,
    Only (..),
    execute,
    lastInsertRowId,
    query,
    query_,
    withImmediateTransaction,
    withTransaction,
  )
import Whorlytail.BacklogCommand (BacklogCommand, SomeBacklogCommand (..), applyBacklogCommand, encodeBacklogCommand)
import Whorlytail.Json (BacklogDecodeError (..), decodeBacklog, encodeBacklog)
import Whorlytail.Backlog (Backlog, emptyBacklog)
import Whorlytail.Tenant.Db (TenantDb, tenantConnection)

newtype SequenceNumber = SequenceNumber Int64
  deriving (Eq, Ord, Show)

data LoadError
  = UndecodableLogEntry SequenceNumber String
  | ReplayRefused SequenceNumber Text
  deriving (Eq, Show)

data SnapshotError
  = SnapshotUndecodable SequenceNumber BacklogDecodeError
  | SnapshotContradictsLog SequenceNumber LoadError
  deriving (Eq, Show)

data LoadedBacklog = LoadedBacklog
  { loadedBacklog :: Backlog,
    skippedSnapshot :: Maybe SnapshotError
  }
  deriving (Eq, Show)

snapshotInterval :: Int64
snapshotInterval = 100

loadBacklog :: TenantDb -> IO (Either LoadError LoadedBacklog)
loadBacklog tenant = withTransaction (tenantConnection tenant) (loadFromSnapshot (tenantConnection tenant))

-- Appends the command to the log only if the backlog accepts it; the load, the decision, the append and any snapshot share one transaction.
executeCommand :: TenantDb -> BacklogCommand r -> IO (Either LoadError r)
executeCommand tenant command =
  withImmediateTransaction conn $ do
    loaded <- loadFromSnapshot conn
    case loaded of
      Left err -> pure (Left err)
      Right LoadedBacklog {loadedBacklog} -> case applyBacklogCommand command loadedBacklog of
        (result, Nothing) -> pure (Right result)
        (result, Just backlog') -> do
          position <- appendCommand conn command
          when (position `mod` snapshotInterval == 0) (writeSnapshot conn position backlog')
          pure (Right result)
  where
    conn = tenantConnection tenant

-- A snapshot is a cache of the log: one that is unreadable or disagrees with the log is skipped and reported, and the log decides.
loadFromSnapshot :: Connection -> IO (Either LoadError LoadedBacklog)
loadFromSnapshot conn =
  latestSnapshot conn >>= \case
    Nothing -> fmap (`LoadedBacklog` Nothing) <$> replayAfter conn startOfLog emptyBacklog
    Just (position, snapshotJson) -> case decodeSnapshot snapshotJson of
      Left err -> replayInstead (SnapshotUndecodable position err)
      Right backlog ->
        replayAfter conn position backlog >>= \case
          Right backlog' -> pure (Right (LoadedBacklog backlog' Nothing))
          Left err -> replayInstead (SnapshotContradictsLog position err)
  where
    replayInstead skipped = fmap (`LoadedBacklog` Just skipped) <$> replayAfter conn startOfLog emptyBacklog

startOfLog :: SequenceNumber
startOfLog = SequenceNumber 0

latestSnapshot :: Connection -> IO (Maybe (SequenceNumber, Text))
latestSnapshot conn = do
  rows <-
    query_
      conn
      "SELECT last_sequence, backlog FROM snapshots \
      \WHERE last_sequence <= (SELECT COALESCE(MAX(sequence), 0) FROM command_log) \
      \ORDER BY last_sequence DESC LIMIT 1"
  pure $ case rows of
    [(position, snapshotJson)] -> Just (SequenceNumber position, snapshotJson)
    _ -> Nothing

decodeSnapshot :: Text -> Either BacklogDecodeError Backlog
decodeSnapshot snapshotJson = do
  value <- first MalformedBacklog (eitherDecodeStrict (encodeUtf8 snapshotJson) :: Either String Value)
  decodeBacklog value

replayAfter :: Connection -> SequenceNumber -> Backlog -> IO (Either LoadError Backlog)
replayAfter conn (SequenceNumber after) backlog = do
  entries <- query conn "SELECT sequence, command FROM command_log WHERE sequence > ? ORDER BY sequence" (Only after)
  pure (foldM replayEntry backlog entries)

replayEntry :: Backlog -> (Int64, Text) -> Either LoadError Backlog
replayEntry backlog (sequenceNumber, commandJson) = do
  SomeBacklogCommand command <-
    first (UndecodableLogEntry position) (eitherDecodeStrict (encodeUtf8 commandJson))
  case applyBacklogCommand command backlog of
    (_, Just backlog') -> Right backlog'
    (_, Nothing) -> Left (ReplayRefused position commandJson)
  where
    position = SequenceNumber sequenceNumber

appendCommand :: Connection -> BacklogCommand r -> IO Int64
appendCommand conn command = do
  execute
    conn
    "INSERT INTO command_log (recorded_at, command) VALUES (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)"
    (Only (jsonText (encodeBacklogCommand command)))
  lastInsertRowId conn

writeSnapshot :: Connection -> Int64 -> Backlog -> IO ()
writeSnapshot conn position backlog =
  execute
    conn
    "INSERT OR REPLACE INTO snapshots (last_sequence, created_at, backlog) VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)"
    (position, jsonText (encodeBacklog backlog))

jsonText :: Value -> Text
jsonText = decodeUtf8 . LazyByteString.toStrict . encode
