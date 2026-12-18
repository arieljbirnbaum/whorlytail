{-# LANGUAGE GADTs #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Tenant.BacklogStore
  ( SequenceNumber (..),
    LoadError (..),
    SnapshotError (..),
    LoadedPlan (..),
    StoredCommand (..),
    snapshotInterval,
    loadPlan,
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
    withTransaction,
  )
import Whorlytail.BacklogCommand
  ( BacklogCommand,
    SomeBacklogCommand (..),
    applyBacklogCommand,
    encodeBacklogCommand,
    parseLoggedBacklogCommand,
  )
import Whorlytail.Json
  ( DecodeError (..),
    NotACanonicalUuid,
    PlanDecodeError (..),
    decodePlan,
    decodeWith,
    encodePlan,
    plainPlanIds,
  )
import Whorlytail.Plan (Plan, emptyPlan)
import Whorlytail.Tenant.Db (PlanDb, planConnection)

newtype SequenceNumber = SequenceNumber Int64
  deriving (Eq, Ord, Show)

data LoadError
  = UndecodableLogEntry SequenceNumber (DecodeError NotACanonicalUuid)
  | ReplayRefused SequenceNumber Text
  deriving (Eq, Show)

data SnapshotError
  = SnapshotUndecodable SequenceNumber (PlanDecodeError NotACanonicalUuid)
  | SnapshotContradictsLog SequenceNumber LoadError
  deriving (Show)

data LoadedPlan = LoadedPlan
  { loadedPlan :: Plan,
    loadedVersion :: Int64,
    skippedSnapshot :: Maybe SnapshotError
  }
  deriving (Show)

data StoredCommand r
  = StoredApplied r Int64
  | StoredRepeated Int64
  | StoredStale Int64
  | StoredRefused r Int64
  deriving (Show)

snapshotInterval :: Int64
snapshotInterval = 100

-- Read in a deferred transaction so concurrent loads share the WAL. Repair of a
-- corrupt snapshot runs afterward in its own immediate write transaction: upgrading
-- a deferred read in place can fail with SQLITE_BUSY_SNAPSHOT, which ignores busy_timeout.
loadPlan :: PlanDb -> IO (Either LoadError LoadedPlan)
loadPlan tenant = do
  let conn = planConnection tenant
  loaded <- withTransaction conn (loadFromSnapshot conn LeaveCorruptSnapshot)
  case loaded of
    Right LoadedPlan {loadedPlan = plan, loadedVersion = version, skippedSnapshot = Just skipped} -> do
      withImmediateTransaction conn (replaceSnapshot conn (skippedPosition skipped) version plan)
      pure loaded
    other -> pure other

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
            loaded <- loadFromSnapshot conn ReplaceCorruptSnapshot
            case loaded of
              Left err -> pure (Left err)
              Right LoadedPlan {loadedPlan = plan} -> case applyBacklogCommand command plan of
                (result, Nothing) -> pure (Right (StoredRefused result current))
                (result, Just plan') -> do
                  position <- appendCommand conn key command
                  when (position `mod` snapshotInterval == 0) (writeSnapshot conn position plan')
                  pure (Right (StoredApplied result position))
  where
    conn = planConnection tenant

data CorruptSnapshotAction
  = ReplaceCorruptSnapshot
  | LeaveCorruptSnapshot

loadFromSnapshot :: Connection -> CorruptSnapshotAction -> IO (Either LoadError LoadedPlan)
loadFromSnapshot conn action =
  latestSnapshot conn >>= \case
    Nothing -> replayAfter conn startOfLog emptyPlan >>= stamp Nothing
    Just (position, snapshotJson) -> case decodeSnapshot snapshotJson of
      Left err -> replayInstead (SnapshotUndecodable position err)
      Right plan ->
        replayAfter conn position plan >>= \case
          Right plan' -> stamp Nothing (Right plan')
          Left err -> replayInstead (SnapshotContradictsLog position err)
  where
    replayInstead skipped = do
      replayed <- replayAfter conn startOfLog emptyPlan
      case replayed of
        Left err -> pure (Left err)
        Right plan -> do
          version <- logHead conn
          case action of
            ReplaceCorruptSnapshot -> replaceSnapshot conn (skippedPosition skipped) version plan
            LeaveCorruptSnapshot -> pure ()
          pure (Right (LoadedPlan plan version (Just skipped)))
    stamp skipped replayed = case replayed of
      Left err -> pure (Left err)
      Right plan -> do
        version <- logHead conn
        pure (Right (LoadedPlan plan version skipped))

logHead :: Connection -> IO Int64
logHead conn = do
  rows <- query_ conn "SELECT COALESCE(MAX(sequence), 0) FROM command_log"
  pure $ case rows of
    [Only version] -> version
    _ -> 0

skippedPosition :: SnapshotError -> SequenceNumber
skippedPosition (SnapshotUndecodable position _) = position
skippedPosition (SnapshotContradictsLog position _) = position

replaceSnapshot :: Connection -> SequenceNumber -> Int64 -> Plan -> IO ()
replaceSnapshot conn (SequenceNumber bad) version plan = do
  execute conn "DELETE FROM snapshots WHERE last_sequence = ?" (Only bad)
  when (version > 0) (writeSnapshot conn version plan)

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

decodeSnapshot :: Text -> Either (PlanDecodeError NotACanonicalUuid) Plan
decodeSnapshot snapshotJson = do
  value <- first (UndecodablePlan . MalformedJson) (eitherDecodeStrict (encodeUtf8 snapshotJson))
  decodePlan plainPlanIds value

replayAfter :: Connection -> SequenceNumber -> Plan -> IO (Either LoadError Plan)
replayAfter conn (SequenceNumber after) plan = do
  entries <- query conn "SELECT sequence, command FROM command_log WHERE sequence > ? ORDER BY sequence" (Only after)
  pure (foldM replayEntry plan entries)

replayEntry :: Plan -> (Int64, Text) -> Either LoadError Plan
replayEntry plan (sequenceNumber, commandJson) = do
  SomeBacklogCommand command <-
    first (UndecodableLogEntry position) (decodeLogEntry commandJson)
  case applyBacklogCommand command plan of
    (_, Just plan') -> Right plan'
    (_, Nothing) -> Left (ReplayRefused position commandJson)
  where
    position = SequenceNumber sequenceNumber

decodeLogEntry :: Text -> Either (DecodeError NotACanonicalUuid) SomeBacklogCommand
decodeLogEntry commandJson = do
  value <- first MalformedJson (eitherDecodeStrict (encodeUtf8 commandJson))
  decodeWith (\fields -> objectFields fields >>= parseLoggedBacklogCommand plainPlanIds) value
  where
    objectFields (Object fields) = pure fields
    objectFields _ = lift (fail "a logged command must be an object")

appendCommand :: Connection -> Text -> BacklogCommand r -> IO Int64
appendCommand conn key command = do
  execute
    conn
    "INSERT INTO command_log (recorded_at, command, idempotency_key) VALUES (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?, ?)"
    (jsonText (encodeBacklogCommand plainPlanIds command), key)
  lastInsertRowId conn

writeSnapshot :: Connection -> Int64 -> Plan -> IO ()
writeSnapshot conn position plan =
  execute
    conn
    "INSERT OR REPLACE INTO snapshots (last_sequence, created_at, backlog) VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)"
    (position, jsonText (encodePlan plainPlanIds plan))

jsonText :: Value -> Text
jsonText = decodeUtf8 . LazyByteString.toStrict . encode
