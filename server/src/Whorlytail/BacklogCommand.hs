{-# LANGUAGE GADTs #-}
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
  )
where

import Control.Monad.Trans.Class (lift)
import Data.Aeson (Object, Value (Object), object, (.:), (.=))
import Data.Aeson.Key (Key)
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (Parser, explicitParseField)
import Data.Text (Text)
import Whorlytail.Backlog
import Whorlytail.Json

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
encodeBacklogCommand ids command = object $ case command of
  SetGoal goalId payload -> tag "setGoal" <> [goal goalId] <> goalPayloadFields payload
  RemoveGoal goalId -> tag "removeGoal" <> [goal goalId]
  AddDependencyEdge edge -> tag "addDependencyEdge" <> edgeFields ids "blocker" "blocked" edge
  RemoveDependencyEdge edge -> tag "removeDependencyEdge" <> edgeFields ids "blocker" "blocked" edge
  SetParent edge -> tag "setParent" <> edgeFields ids "child" "parent" edge
  UnsetParent goalId -> tag "unsetParent" <> [goal goalId]
  SetState status goalId -> tag "setState" <> ["state" .= encodeGoalStatus status, goal goalId]
  Bulk commands -> tag "bulk" <> ["commands" .= map (encodeSome ids) commands]
  where
    tag name = ["command" .= (name :: Text)]
    goal goalId = "goal" .= renderGoalId ids goalId

encodeSome :: GoalIds e -> SomeBacklogCommand -> Value
encodeSome ids (SomeBacklogCommand command) = encodeBacklogCommand ids command

data BulkPosition = Outer | Inner

parseBacklogCommand :: GoalIds e -> Object -> IdParser e SomeBacklogCommand
parseBacklogCommand ids = parseCommand ids Outer

parseCommand :: GoalIds e -> BulkPosition -> Object -> IdParser e SomeBacklogCommand
parseCommand ids position fields = do
  tag <- lift (fields .: "command")
  case position of
    Inner -> case innerFields tag of
      Just allowed -> lift (onlyExpected allowed fields)
      Nothing -> pure ()
    Outer -> pure ()
  case (tag :: Text, position) of
    ("bulk", Outer) -> do
      entries <- lift (fields .: "commands")
      steps <- traverse (parseEntry ids) entries
      pure (SomeBacklogCommand (Bulk steps))
    ("bulk", Inner) -> lift (fail "bulk commands cannot be nested")
    ("setGoal", _) -> SomeBacklogCommand <$> (SetGoal <$> goal "goal" <*> lift (parseGoalPayload fields))
    ("removeGoal", _) -> SomeBacklogCommand . RemoveGoal <$> goal "goal"
    ("addDependencyEdge", _) -> SomeBacklogCommand . AddDependencyEdge <$> parseDependencyEdge ids "blocker" "blocked" fields
    ("removeDependencyEdge", _) -> SomeBacklogCommand . RemoveDependencyEdge <$> parseDependencyEdge ids "blocker" "blocked" fields
    ("setParent", _) -> SomeBacklogCommand . SetParent <$> parseDependencyEdge ids "child" "parent" fields
    ("unsetParent", _) -> SomeBacklogCommand . UnsetParent <$> goal "goal"
    ("setState", _) -> SomeBacklogCommand <$> (SetState <$> lift (explicitParseField parseGoalStatus fields "state") <*> goal "goal")
    (unknown, _) -> lift (fail ("unknown command " <> show unknown))
  where
    goal = goalIdField ids fields

parseEntry :: GoalIds e -> Value -> IdParser e SomeBacklogCommand
parseEntry ids (Object fields) = parseCommand ids Inner fields
parseEntry _ _ = lift (fail "each bulk entry must be an object")

innerFields :: Text -> Maybe [Key]
innerFields tag = case tag of
  "setGoal" -> Just ["command", "goal", "title", "description"]
  "removeGoal" -> Just ["command", "goal"]
  "addDependencyEdge" -> Just ["command", "blocker", "blocked"]
  "removeDependencyEdge" -> Just ["command", "blocker", "blocked"]
  "setParent" -> Just ["command", "child", "parent"]
  "unsetParent" -> Just ["command", "goal"]
  "setState" -> Just ["command", "state", "goal"]
  _ -> Nothing

onlyExpected :: [Key] -> Object -> Parser ()
onlyExpected allowed fields = case filter (`notElem` allowed) (KeyMap.keys fields) of
  [] -> pure ()
  unexpected -> fail ("unexpected fields " <> show unexpected)
