{-# LANGUAGE GADTs #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.BacklogCommand
  ( BacklogCommand (..),
    SomeBacklogCommand (..),
    EdgeRejection,
    BatchRejection (..),
    CommandFailure (..),
    applyBacklogCommand,
    encodeBacklogCommand,
    parseBacklogCommand,
    parseLoggedBacklogCommand,
  )
where

import Autodocodec (toJSONViaCodec)
import Control.Monad.Trans.Class (lift)
import Control.Monad.Trans.Except (except)
import Data.Aeson (Object, Value (Object))
import Data.Aeson.Key (Key)
import Data.Text (Text)
import Whorlytail.Backlog
import Whorlytail.Json
import Whorlytail.Wire.Backlog
  ( WireDependencyEdge (..),
    WireParentEdge (..),
  )
import Whorlytail.Wire.Command
  ( WireBacklogCommand (..),
    parseWireBacklogCommand,
    parseWireBacklogCommandFromLog,
  )

type EdgeRejection = Either GoalNotFoundError DependencyCycleError

data BacklogCommand r where
  SetGoal :: GoalId -> GoalPayload -> BacklogCommand ()
  RemoveGoal :: GoalId -> BacklogCommand ()
  AddDependencyEdge :: DependencyEdge -> BacklogCommand (Either EdgeRejection ())
  RemoveDependencyEdge :: DependencyEdge -> BacklogCommand ()
  SetParent :: DependencyEdge -> BacklogCommand (Either SetParentError ())
  UnsetParent :: GoalId -> BacklogCommand ()
  SetState :: GoalStatus -> GoalId -> BacklogCommand (Either SetStateError ())
  Bulk :: [SomeBacklogCommand] -> BacklogCommand (Either BatchRejection ())

data SomeBacklogCommand where
  SomeBacklogCommand :: BacklogCommand r -> SomeBacklogCommand

data BatchRejection
  = CommandFailed Int CommandFailure
  | InvalidFinalState InvalidBacklogError
  deriving (Eq, Show)

data CommandFailure
  = FailedGoalNotFound GoalNotFoundError
  | NestedBulk
  deriving (Eq, Show)

applyBacklogCommand :: BacklogCommand r -> Backlog -> (r, Maybe Backlog)
applyBacklogCommand command = case command of
  SetGoal goalId goalData -> total (setGoal goalId goalData)
  RemoveGoal goalId -> total (removeGoal goalId)
  AddDependencyEdge edge -> refusable (addDependencyEdge edge)
  RemoveDependencyEdge edge -> total (removeDependencyEdge edge)
  SetParent edge -> refusable (setParent edge)
  UnsetParent goalId -> total (unsetParent goalId)
  SetState goalState goalId -> refusable (setState goalState goalId)
  Bulk commands -> applyBulk commands

applyBulk :: [SomeBacklogCommand] -> Backlog -> (Either BatchRejection (), Maybe Backlog)
applyBulk commands backlog = case commandEdits commands of
  Left index -> (Left (CommandFailed index NestedBulk), Nothing)
  Right edits -> case applyEdits edits backlog of
    Left (EditGoalNotFound index err) -> (Left (CommandFailed index (FailedGoalNotFound err)), Nothing)
    Left (EditInvalidBacklog err) -> (Left (InvalidFinalState err), Nothing)
    Right backlog' -> (Right (), Just backlog')

commandEdits :: [SomeBacklogCommand] -> Either Int [BacklogEdit]
commandEdits commands = traverse (uncurry editAt) (zip [0 :: Int ..] commands)
  where
    editAt index (SomeBacklogCommand command) = case command of
      SetGoal goalId payload -> Right (EditSetGoal goalId payload)
      RemoveGoal goalId -> Right (EditRemoveGoal goalId)
      AddDependencyEdge edge -> Right (EditAddDependency edge)
      RemoveDependencyEdge edge -> Right (EditRemoveDependency edge)
      SetParent edge -> Right (EditSetParent edge)
      UnsetParent goalId -> Right (EditUnsetParent goalId)
      SetState status goalId -> Right (EditSetState status goalId)
      Bulk _ -> Left index

total :: (Backlog -> Backlog) -> Backlog -> ((), Maybe Backlog)
total mutation backlog = ((), Just (mutation backlog))

refusable :: (Backlog -> Either rejection Backlog) -> Backlog -> (Either rejection (), Maybe Backlog)
refusable mutation backlog = case mutation backlog of
  Left rejection -> (Left rejection, Nothing)
  Right backlog' -> (Right (), Just backlog')

encodeBacklogCommand :: GoalIds e -> BacklogCommand r -> Value
encodeBacklogCommand ids = toJSONViaCodec . toWire ids

toWire :: GoalIds e -> BacklogCommand r -> WireBacklogCommand
toWire ids = \case
  SetGoal goalId payload -> WireSetGoal (renderGoalId ids goalId) payload
  RemoveGoal goalId -> WireRemoveGoal (renderGoalId ids goalId)
  AddDependencyEdge edge -> WireAddDependencyEdge (wireDependency ids edge)
  RemoveDependencyEdge edge -> WireRemoveDependencyEdge (wireDependency ids edge)
  SetParent edge -> WireSetParent (toWireParent ids edge)
  UnsetParent goalId -> WireUnsetParent (renderGoalId ids goalId)
  SetState status goalId -> WireSetState status (renderGoalId ids goalId)
  Bulk commands -> WireBulk (map (encodeSomeWire ids) commands)

encodeSomeWire :: GoalIds e -> SomeBacklogCommand -> WireBacklogCommand
encodeSomeWire ids (SomeBacklogCommand command) = toWire ids command

wireDependency :: GoalIds e -> DependencyEdge -> WireDependencyEdge
wireDependency ids (from `Blocks` to) =
  WireDependencyEdge
    { wireBlocker = renderGoalId ids from,
      wireBlocked = renderGoalId ids to
    }

toWireParent :: GoalIds e -> DependencyEdge -> WireParentEdge
toWireParent ids (child `Blocks` parent) =
  WireParentEdge
    { wireChild = renderGoalId ids child,
      wireParent = renderGoalId ids parent
    }

data BulkPosition = Outer | Inner

parseBacklogCommand :: GoalIds e -> [Key] -> Object -> IdParser e SomeBacklogCommand
parseBacklogCommand ids extra fields = do
  wire <- lift (parseWireBacklogCommand extra (Object fields))
  fromWire ids Outer wire

-- | Replay path for append-only command_log rows, including pre-nesting dependency shapes.
parseLoggedBacklogCommand :: GoalIds e -> Object -> IdParser e SomeBacklogCommand
parseLoggedBacklogCommand ids fields = do
  wire <- lift (parseWireBacklogCommandFromLog (Object fields))
  fromWire ids Outer wire

fromWire :: GoalIds e -> BulkPosition -> WireBacklogCommand -> IdParser e SomeBacklogCommand
fromWire ids position = \case
  WireSetGoal goal payload ->
    SomeBacklogCommand <$> (SetGoal <$> resolve ids goal <*> pure payload)
  WireRemoveGoal goal ->
    SomeBacklogCommand . RemoveGoal <$> resolve ids goal
  WireAddDependencyEdge edge ->
    SomeBacklogCommand . AddDependencyEdge <$> resolveDependency ids edge
  WireRemoveDependencyEdge edge ->
    SomeBacklogCommand . RemoveDependencyEdge <$> resolveDependency ids edge
  WireSetParent edge ->
    SomeBacklogCommand . SetParent <$> resolveParent ids edge
  WireUnsetParent goal ->
    SomeBacklogCommand . UnsetParent <$> resolve ids goal
  WireSetState status goal ->
    SomeBacklogCommand <$> (SetState status <$> resolve ids goal)
  WireBulk commands -> case position of
    Inner -> lift (fail "bulk commands cannot be nested")
    Outer -> do
      steps <- traverse (fromWire ids Inner) commands
      pure (SomeBacklogCommand (Bulk steps))

resolve :: GoalIds e -> Text -> IdParser e GoalId
resolve ids = except . resolveGoalId ids

resolveDependency :: GoalIds e -> WireDependencyEdge -> IdParser e DependencyEdge
resolveDependency ids edge =
  Blocks
    <$> resolve ids (wireBlocker edge)
    <*> resolve ids (wireBlocked edge)

resolveParent :: GoalIds e -> WireParentEdge -> IdParser e DependencyEdge
resolveParent ids edge =
  Blocks
    <$> resolve ids (wireChild edge)
    <*> resolve ids (wireParent edge)
