{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.BacklogCommand
  ( BacklogCommand (..),
    SomeBacklogCommand (..),
    EdgeRejection,
    applyBacklogCommand,
    encodeBacklogCommand,
  )
where

import Data.Aeson (FromJSON (..), Object, Value, object, withObject, (.:), (.=))
import Data.Aeson.Types (Parser, explicitParseField)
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

encodeBacklogCommand :: BacklogCommand r -> Value
encodeBacklogCommand command = object $ case command of
  SetGoal goalId goalData -> tag "setGoal" <> ["goal" .= encodeGoalId goalId] <> goalDataFields goalData
  RemoveGoal goalId -> tag "removeGoal" <> ["goal" .= encodeGoalId goalId]
  AddDependencyEdge edge -> tag "addDependencyEdge" <> edgeFields "blocker" "blocked" edge
  RemoveDependencyEdge edge -> tag "removeDependencyEdge" <> edgeFields "blocker" "blocked" edge
  SetParent edge -> tag "setParent" <> edgeFields "child" "parent" edge
  UnsetParent goalId -> tag "unsetParent" <> ["goal" .= encodeGoalId goalId]
  SetState goalState goalId -> tag "setState" <> ["state" .= encodeGoalState goalState, "goal" .= encodeGoalId goalId]
  where
    tag name = ["command" .= (name :: Text)]

instance FromJSON SomeBacklogCommand where
  parseJSON = withObject "BacklogCommand" $ \fields -> do
    tag <- fields .: "command"
    parseCommand tag fields

parseCommand :: Text -> Object -> Parser SomeBacklogCommand
parseCommand tag fields = case tag of
  "setGoal" -> SomeBacklogCommand <$> (SetGoal <$> goal "goal" <*> parseGoalData fields)
  "removeGoal" -> SomeBacklogCommand . RemoveGoal <$> goal "goal"
  "addDependencyEdge" -> SomeBacklogCommand . AddDependencyEdge <$> parseDependencyEdge "blocker" "blocked" fields
  "removeDependencyEdge" -> SomeBacklogCommand . RemoveDependencyEdge <$> parseDependencyEdge "blocker" "blocked" fields
  "setParent" -> SomeBacklogCommand . SetParent <$> parseDependencyEdge "child" "parent" fields
  "unsetParent" -> SomeBacklogCommand . UnsetParent <$> goal "goal"
  "setState" -> SomeBacklogCommand <$> (SetState <$> explicitParseField parseGoalState fields "state" <*> goal "goal")
  unknown -> fail ("unknown command " <> show unknown)
  where
    goal = explicitParseField parseGoalId fields
