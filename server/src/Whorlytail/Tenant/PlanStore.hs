{-# LANGUAGE GADTs #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Tenant.PlanStore
  ( SequenceNumber (..),
    LoadError (..),
    SnapshotError (..),
    LoadedPlan (..),
    snapshotInterval,
    loadPlan,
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
import Whorlytail.Command (Command, SomeCommand (..), applyCommand, encodeCommand)
import Whorlytail.Json (PlanDecodeError (..), decodePlan, encodePlan)
import Whorlytail.Plan (PlanState, emptyPlan)
import Whorlytail.Tenant.Db (TenantDb, tenantConnection)

newtype SequenceNumber = SequenceNumber Int64
  deriving (Eq, Ord, Show)

data LoadError
  = UndecodableLogEntry SequenceNumber String
  | ReplayRefused SequenceNumber Text
  deriving (Eq, Show)

data SnapshotError
  = SnapshotUndecodable SequenceNumber PlanDecodeError
  | SnapshotContradictsLog SequenceNumber LoadError
  deriving (Eq, Show)

data LoadedPlan = LoadedPlan
  { loadedPlan :: PlanState,
    skippedSnapshot :: Maybe SnapshotError
  }
  deriving (Eq, Show)

snapshotInterval :: Int64
snapshotInterval = 100

loadPlan :: TenantDb -> IO (Either LoadError LoadedPlan)
loadPlan tenant = withTransaction (tenantConnection tenant) (loadFromSnapshot (tenantConnection tenant))

-- Appends the command to the log only if the plan accepts it; the load, the decision, the append and any snapshot share one transaction.
executeCommand :: TenantDb -> Command r -> IO (Either LoadError r)
executeCommand tenant command =
  withImmediateTransaction conn $ do
    loaded <- loadFromSnapshot conn
    case loaded of
      Left err -> pure (Left err)
      Right LoadedPlan {loadedPlan} -> case applyCommand command loadedPlan of
        (result, Nothing) -> pure (Right result)
        (result, Just plan') -> do
          position <- appendCommand conn command
          when (position `mod` snapshotInterval == 0) (writeSnapshot conn position plan')
          pure (Right result)
  where
    conn = tenantConnection tenant

-- A snapshot is a cache of the log: one that is unreadable or disagrees with the log is skipped and reported, and the log decides.
loadFromSnapshot :: Connection -> IO (Either LoadError LoadedPlan)
loadFromSnapshot conn =
  latestSnapshot conn >>= \case
    Nothing -> fmap (`LoadedPlan` Nothing) <$> replayAfter conn startOfLog emptyPlan
    Just (position, snapshotJson) -> case decodeSnapshot snapshotJson of
      Left err -> replayInstead (SnapshotUndecodable position err)
      Right plan ->
        replayAfter conn position plan >>= \case
          Right plan' -> pure (Right (LoadedPlan plan' Nothing))
          Left err -> replayInstead (SnapshotContradictsLog position err)
  where
    replayInstead skipped = fmap (`LoadedPlan` Just skipped) <$> replayAfter conn startOfLog emptyPlan

startOfLog :: SequenceNumber
startOfLog = SequenceNumber 0

latestSnapshot :: Connection -> IO (Maybe (SequenceNumber, Text))
latestSnapshot conn = do
  rows <-
    query_
      conn
      "SELECT last_sequence, plan FROM snapshots \
      \WHERE last_sequence <= (SELECT COALESCE(MAX(sequence), 0) FROM command_log) \
      \ORDER BY last_sequence DESC LIMIT 1"
  pure $ case rows of
    [(position, snapshotJson)] -> Just (SequenceNumber position, snapshotJson)
    _ -> Nothing

decodeSnapshot :: Text -> Either PlanDecodeError PlanState
decodeSnapshot snapshotJson = do
  value <- first MalformedPlan (eitherDecodeStrict (encodeUtf8 snapshotJson) :: Either String Value)
  decodePlan value

replayAfter :: Connection -> SequenceNumber -> PlanState -> IO (Either LoadError PlanState)
replayAfter conn (SequenceNumber after) plan = do
  entries <- query conn "SELECT sequence, command FROM command_log WHERE sequence > ? ORDER BY sequence" (Only after)
  pure (foldM replayEntry plan entries)

replayEntry :: PlanState -> (Int64, Text) -> Either LoadError PlanState
replayEntry plan (sequenceNumber, commandJson) = do
  SomeCommand command <-
    first (UndecodableLogEntry position) (eitherDecodeStrict (encodeUtf8 commandJson))
  case applyCommand command plan of
    (_, Just plan') -> Right plan'
    (_, Nothing) -> Left (ReplayRefused position commandJson)
  where
    position = SequenceNumber sequenceNumber

appendCommand :: Connection -> Command r -> IO Int64
appendCommand conn command = do
  execute
    conn
    "INSERT INTO command_log (recorded_at, command) VALUES (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)"
    (Only (jsonText (encodeCommand command)))
  lastInsertRowId conn

writeSnapshot :: Connection -> Int64 -> PlanState -> IO ()
writeSnapshot conn position plan =
  execute
    conn
    "INSERT OR REPLACE INTO snapshots (last_sequence, created_at, plan) VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)"
    (position, jsonText (encodePlan plan))

jsonText :: Value -> Text
jsonText = decodeUtf8 . LazyByteString.toStrict . encode
