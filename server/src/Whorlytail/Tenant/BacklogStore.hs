{-# LANGUAGE GADTs #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Tenant.BacklogStore
  ( SequenceNumber (..),
    LoadError (..),
    SnapshotError (..),
    LoadedBacklog (..),
    StoredCommand (..),
    snapshotInterval,
    loadBacklog,
    executeCommand,
  )
where

import Control.Monad (foldM, when)
import Control.Monad.Trans.Class (lift)
import Data.Aeson (Value (..), eitherDecodeStrict, encode)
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
  )
import Whorlytail.BacklogCommand (BacklogCommand, SomeBacklogCommand (..), applyBacklogCommand, encodeBacklogCommand, parseLoggedBacklogCommand)
import Whorlytail.Json (BacklogDecodeError (..), DecodeError (..), NotACanonicalUuid, decodeBacklog, decodeWith, encodeBacklog, plainGoalIds)
import Whorlytail.Backlog (Backlog, emptyBacklog)
import Whorlytail.Tenant.Db (PlanDb, planConnection)

newtype SequenceNumber = SequenceNumber Int64
  deriving (Eq, Ord, Show)

data LoadError
  = UndecodableLogEntry SequenceNumber (DecodeError NotACanonicalUuid)
  | ReplayRefused SequenceNumber Text
  deriving (Eq, Show)

data SnapshotError
  = SnapshotUndecodable SequenceNumber (BacklogDecodeError NotACanonicalUuid)
  | SnapshotContradictsLog SequenceNumber LoadError
  deriving (Eq, Show)

data LoadedBacklog = LoadedBacklog
  { loadedBacklog :: Backlog,
    loadedVersion :: Int64,
    skippedSnapshot :: Maybe SnapshotError
  }
  deriving (Eq, Show)

data StoredCommand r
  = StoredApplied r Int64
  | StoredRepeated Int64
  | StoredStale Int64
  | StoredRefused r Int64
  deriving (Eq, Show)

snapshotInterval :: Int64
snapshotInterval = 100

loadBacklog :: PlanDb -> IO (Either LoadError LoadedBacklog)
loadBacklog tenant = withImmediateTransaction (planConnection tenant) (loadFromSnapshot (planConnection tenant))

-- The key is looked up before the version. A stored key returns that entry's sequence and
-- does not append. A new key is applied only when expected is the current log sequence.
-- A refusal is not stored. The load, the decision, the append and any snapshot share one transaction.
executeCommand :: PlanDb -> Text -> Int64 -> BacklogCommand r -> IO (Either LoadError (StoredCommand r))
executeCommand tenant key expected command =
  withImmediateTransaction conn $ do
    stored <- query conn "SELECT sequence FROM command_log WHERE idempotency_key = ?" (Only key)
    case stored of
      [Only position] -> pure (Right (StoredRepeated position))
      _ -> do
        current <- logHead conn
        if expected /= current
          then pure (Right (StoredStale current))
          else do
            loaded <- loadFromSnapshot conn
            case loaded of
              Left err -> pure (Left err)
              Right LoadedBacklog {loadedBacklog} -> case applyBacklogCommand command loadedBacklog of
                (result, Nothing) -> pure (Right (StoredRefused result current))
                (result, Just backlog') -> do
                  position <- appendCommand conn key command
                  when (position `mod` snapshotInterval == 0) (writeSnapshot conn position backlog')
                  pure (Right (StoredApplied result position))
  where
    conn = planConnection tenant

-- A snapshot is a cache of the log: one that is unreadable or disagrees with the log is skipped, reported and replaced by a fresh snapshot of the full replay.
loadFromSnapshot :: Connection -> IO (Either LoadError LoadedBacklog)
loadFromSnapshot conn =
  latestSnapshot conn >>= \case
    Nothing -> replayAfter conn startOfLog emptyBacklog >>= stamp Nothing
    Just (position, snapshotJson) -> case decodeSnapshot snapshotJson of
      Left err -> replayInstead (SnapshotUndecodable position err)
      Right backlog ->
        replayAfter conn position backlog >>= \case
          Right backlog' -> stamp Nothing (Right backlog')
          Left err -> replayInstead (SnapshotContradictsLog position err)
  where
    replayInstead skipped = do
      replayed <- replayAfter conn startOfLog emptyBacklog
      case replayed of
        Left err -> pure (Left err)
        Right backlog -> do
          replaceSnapshot conn (skippedPosition skipped) backlog
          stamp (Just skipped) (Right backlog)
    stamp skipped replayed = case replayed of
      Left err -> pure (Left err)
      Right backlog -> do
        version <- logHead conn
        pure (Right (LoadedBacklog backlog version skipped))

logHead :: Connection -> IO Int64
logHead conn = do
  rows <- query_ conn "SELECT COALESCE(MAX(sequence), 0) FROM command_log"
  pure $ case rows of
    [Only version] -> version
    _ -> 0

skippedPosition :: SnapshotError -> SequenceNumber
skippedPosition (SnapshotUndecodable position _) = position
skippedPosition (SnapshotContradictsLog position _) = position

replaceSnapshot :: Connection -> SequenceNumber -> Backlog -> IO ()
replaceSnapshot conn (SequenceNumber bad) backlog = do
  execute conn "DELETE FROM snapshots WHERE last_sequence = ?" (Only bad)
  latest <- query_ conn "SELECT MAX(sequence) FROM command_log"
  case latest of
    [Only (Just position)] -> writeSnapshot conn position backlog
    _ -> pure ()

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

decodeSnapshot :: Text -> Either (BacklogDecodeError NotACanonicalUuid) Backlog
decodeSnapshot snapshotJson = do
  value <- first (UndecodableBacklog . MalformedJson) (eitherDecodeStrict (encodeUtf8 snapshotJson))
  decodeBacklog plainGoalIds value

replayAfter :: Connection -> SequenceNumber -> Backlog -> IO (Either LoadError Backlog)
replayAfter conn (SequenceNumber after) backlog = do
  entries <- query conn "SELECT sequence, command FROM command_log WHERE sequence > ? ORDER BY sequence" (Only after)
  pure (foldM replayEntry backlog entries)

replayEntry :: Backlog -> (Int64, Text) -> Either LoadError Backlog
replayEntry backlog (sequenceNumber, commandJson) = do
  SomeBacklogCommand command <-
    first (UndecodableLogEntry position) (decodeLogEntry commandJson)
  case applyBacklogCommand command backlog of
    (_, Just backlog') -> Right backlog'
    (_, Nothing) -> Left (ReplayRefused position commandJson)
  where
    position = SequenceNumber sequenceNumber

decodeLogEntry :: Text -> Either (DecodeError NotACanonicalUuid) SomeBacklogCommand
decodeLogEntry commandJson = do
  value <- first MalformedJson (eitherDecodeStrict (encodeUtf8 commandJson))
  decodeWith (\fields -> objectFields fields >>= parseLoggedBacklogCommand plainGoalIds) value
  where
    objectFields (Object fields) = pure fields
    objectFields _ = lift (fail "a logged command must be an object")

appendCommand :: Connection -> Text -> BacklogCommand r -> IO Int64
appendCommand conn key command = do
  execute
    conn
    "INSERT INTO command_log (recorded_at, command, idempotency_key) VALUES (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?, ?)"
    (jsonText (encodeBacklogCommand plainGoalIds command), key)
  lastInsertRowId conn

writeSnapshot :: Connection -> Int64 -> Backlog -> IO ()
writeSnapshot conn position backlog =
  execute
    conn
    "INSERT OR REPLACE INTO snapshots (last_sequence, created_at, backlog) VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)"
    (position, jsonText (encodeBacklog plainGoalIds backlog))

jsonText :: Value -> Text
jsonText = decodeUtf8 . LazyByteString.toStrict . encode
