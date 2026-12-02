{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Tenant.PlanStore
  ( SequenceNumber (..),
    LoadError (..),
    loadPlan,
    executeCommand,
  )
where

import Control.Monad (foldM)
import Data.Aeson (eitherDecodeStrict, encode)
import Data.Bifunctor (first)
import Data.ByteString.Lazy qualified as LazyByteString
import Data.Int (Int64)
import Data.Text (Text)
import Data.Text.Encoding (decodeUtf8, encodeUtf8)
import Database.SQLite.Simple (Connection, Only (..), execute, query_, withImmediateTransaction, withTransaction)
import Whorlytail.Api.Command (Command, SomeCommand (..), applyCommand, encodeCommand)
import Whorlytail.Plan (PlanState, emptyPlan)
import Whorlytail.Tenant.Db (TenantDb, tenantConnection)

newtype SequenceNumber = SequenceNumber Int64
  deriving (Eq, Ord, Show)

-- Every logged command was accepted when it was appended, so either case means the log was altered or the rules changed.
data LoadError
  = UndecodableLogEntry SequenceNumber String
  | ReplayRefused SequenceNumber Text
  deriving (Eq, Show)

loadPlan :: TenantDb -> IO (Either LoadError PlanState)
loadPlan tenant = withTransaction (tenantConnection tenant) (replayLog (tenantConnection tenant))

-- Appends the command to the log only if the plan accepts it; the load, the decision and the append share one transaction.
executeCommand :: TenantDb -> Command r -> IO (Either LoadError r)
executeCommand tenant command =
  withImmediateTransaction conn $ do
    loaded <- replayLog conn
    case loaded of
      Left err -> pure (Left err)
      Right plan -> case applyCommand command plan of
        (result, Nothing) -> pure (Right result)
        (result, Just _) -> Right result <$ appendCommand conn command
  where
    conn = tenantConnection tenant

replayLog :: Connection -> IO (Either LoadError PlanState)
replayLog conn = do
  entries <- query_ conn "SELECT sequence, command FROM command_log ORDER BY sequence"
  pure (foldM replayEntry emptyPlan entries)

replayEntry :: PlanState -> (Int64, Text) -> Either LoadError PlanState
replayEntry plan (sequenceNumber, commandJson) = do
  SomeCommand command <-
    first (UndecodableLogEntry position) (eitherDecodeStrict (encodeUtf8 commandJson))
  case applyCommand command plan of
    (_, Just plan') -> Right plan'
    (_, Nothing) -> Left (ReplayRefused position commandJson)
  where
    position = SequenceNumber sequenceNumber

appendCommand :: Connection -> Command r -> IO ()
appendCommand conn command =
  execute
    conn
    "INSERT INTO command_log (recorded_at, command) VALUES (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)"
    (Only (decodeUtf8 (LazyByteString.toStrict (encode (encodeCommand command)))))
