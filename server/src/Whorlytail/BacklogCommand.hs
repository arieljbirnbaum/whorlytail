{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.BacklogCommand
  ( BacklogCommand (..),
    SomeBacklogCommand (..),
    EdgeRejection,
    applyBacklogCommand,
    encodeBacklogCommand,
    parseBacklogCommand,
  )
where

import Control.Monad.Trans.Class (lift)
import Data.Aeson (Object, Value, object, (.:), (.=))
import Data.Aeson.Types (explicitParseField)
import Data.Text (Text)
import Whorlytail.Json
import Whorlytail.Backlog

type EdgeRejection = Either GoalNotFoundError DependencyCycleError

data BacklogCommand r where
  SetGoal :: GoalId -> GoalPayload -> BacklogCommand ()
  RemoveGoal :: GoalId -> BacklogCommand ()
  AddDependencyEdge :: DependencyEdge -> BacklogCommand (Either EdgeRejection ())
  RemoveDependencyEdge :: DependencyEdge -> BacklogCommand ()
  SetParent :: DependencyEdge -> BacklogCommand (Either SetParentError ())
  UnsetParent :: GoalId -> BacklogCommand ()
  SetState :: GoalStatus -> GoalId -> BacklogCommand (Either SetStateError ())

data SomeBacklogCommand where
  SomeBacklogCommand :: BacklogCommand r -> SomeBacklogCommand

applyBacklogCommand :: BacklogCommand r -> Backlog -> (r, Maybe Backlog)
applyBacklogCommand command = case command of
  SetGoal goalId goalData -> total (setGoal goalId goalData)
  RemoveGoal goalId -> total (removeGoal goalId)
  AddDependencyEdge edge -> refusable (addDependencyEdge edge)
  RemoveDependencyEdge edge -> total (removeDependencyEdge edge)
  SetParent edge -> refusable (setParent edge)
  UnsetParent goalId -> total (unsetParent goalId)
  SetState goalState goalId -> refusable (setState goalState goalId)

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
  where
    tag name = ["command" .= (name :: Text)]
    goal goalId = "goal" .= renderGoalId ids goalId

parseBacklogCommand :: GoalIds e -> Object -> IdParser e SomeBacklogCommand
parseBacklogCommand ids fields = do
  tag <- lift (fields .: "command")
  case tag :: Text of
    "setGoal" -> SomeBacklogCommand <$> (SetGoal <$> goal "goal" <*> lift (parseGoalPayload fields))
    "removeGoal" -> SomeBacklogCommand . RemoveGoal <$> goal "goal"
    "addDependencyEdge" -> SomeBacklogCommand . AddDependencyEdge <$> parseDependencyEdge ids "blocker" "blocked" fields
    "removeDependencyEdge" -> SomeBacklogCommand . RemoveDependencyEdge <$> parseDependencyEdge ids "blocker" "blocked" fields
    "setParent" -> SomeBacklogCommand . SetParent <$> parseDependencyEdge ids "child" "parent" fields
    "unsetParent" -> SomeBacklogCommand . UnsetParent <$> goal "goal"
    "setState" -> SomeBacklogCommand <$> (SetState <$> lift (explicitParseField parseGoalStatus fields "state") <*> goal "goal")
    unknown -> lift (fail ("unknown command " <> show unknown))
  where
    goal = goalIdField ids fields
