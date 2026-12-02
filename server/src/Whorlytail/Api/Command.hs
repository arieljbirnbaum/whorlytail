{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Command
  ( Command (..),
    SomeCommand (..),
    EdgeRejection,
    applyCommand,
    encodeCommand,
    encodeCommandResult,
  )
where

import Data.Aeson (FromJSON (..), Object, Value, object, withObject, (.:), (.=))
import Data.Aeson.Types (Parser, explicitParseField)
import Data.Text (Text)
import Whorlytail.Api.Json
import Whorlytail.Plan

type EdgeRejection = Either GoalNotFoundError DependencyCycleError

data Command r where
  SetGoal :: GoalId -> GoalData -> Command ()
  RemoveGoal :: GoalId -> Command ()
  AddDependencyEdge :: DependencyEdge -> Command (Either EdgeRejection ())
  RemoveDependencyEdge :: DependencyEdge -> Command ()
  SetParent :: DependencyEdge -> Command (Either SetParentError ())
  UnsetParent :: GoalId -> Command ()
  SetState :: GoalState -> GoalId -> Command (Either SetStateError ())

data SomeCommand where
  SomeCommand :: Command r -> SomeCommand

applyCommand :: Command r -> PlanState -> (r, Maybe PlanState)
applyCommand command = case command of
  SetGoal goalId goalData -> total (setGoal goalId goalData)
  RemoveGoal goalId -> total (removeGoal goalId)
  AddDependencyEdge edge -> refusable (addDependencyEdge edge)
  RemoveDependencyEdge edge -> total (removeDependencyEdge edge)
  SetParent edge -> refusable (setParent edge)
  UnsetParent goalId -> total (unsetParent goalId)
  SetState goalState goalId -> refusable (setState goalState goalId)

total :: (PlanState -> PlanState) -> PlanState -> ((), Maybe PlanState)
total mutation plan = ((), Just (mutation plan))

refusable :: (PlanState -> Either rejection PlanState) -> PlanState -> (Either rejection (), Maybe PlanState)
refusable mutation plan = case mutation plan of
  Left rejection -> (Left rejection, Nothing)
  Right plan' -> (Right (), Just plan')

encodeCommand :: Command r -> Value
encodeCommand command = object $ case command of
  SetGoal goalId goalData -> tag "setGoal" <> ["goal" .= encodeGoalId goalId] <> goalDataFields goalData
  RemoveGoal goalId -> tag "removeGoal" <> ["goal" .= encodeGoalId goalId]
  AddDependencyEdge edge -> tag "addDependencyEdge" <> edgeFields "blocker" "blocked" edge
  RemoveDependencyEdge edge -> tag "removeDependencyEdge" <> edgeFields "blocker" "blocked" edge
  SetParent edge -> tag "setParent" <> edgeFields "child" "parent" edge
  UnsetParent goalId -> tag "unsetParent" <> ["goal" .= encodeGoalId goalId]
  SetState goalState goalId -> tag "setState" <> ["state" .= encodeGoalState goalState, "goal" .= encodeGoalId goalId]
  where
    tag name = ["command" .= (name :: Text)]

encodeCommandResult :: Command r -> r -> Value
encodeCommandResult command = case command of
  SetGoal {} -> encodeAccepted
  RemoveGoal {} -> encodeAccepted
  AddDependencyEdge {} -> encodeOutcome (either encodeGoalNotFound encodeDependencyCycle) encodeAccepted
  RemoveDependencyEdge {} -> encodeAccepted
  SetParent {} ->
    encodeOutcome
      (either encodeGoalNotFound (either encodeUnfinishedChild encodeDependencyCycle))
      encodeAccepted
  UnsetParent {} -> encodeAccepted
  SetState {} -> encodeOutcome (either encodeGoalNotFound encodeUnfinishedChild) encodeAccepted

instance FromJSON SomeCommand where
  parseJSON = withObject "Command" $ \fields -> do
    tag <- fields .: "command"
    parseCommand tag fields

parseCommand :: Text -> Object -> Parser SomeCommand
parseCommand tag fields = case tag of
  "setGoal" -> SomeCommand <$> (SetGoal <$> goal "goal" <*> parseGoalData fields)
  "removeGoal" -> SomeCommand . RemoveGoal <$> goal "goal"
  "addDependencyEdge" -> SomeCommand . AddDependencyEdge <$> parseDependencyEdge "blocker" "blocked" fields
  "removeDependencyEdge" -> SomeCommand . RemoveDependencyEdge <$> parseDependencyEdge "blocker" "blocked" fields
  "setParent" -> SomeCommand . SetParent <$> parseDependencyEdge "child" "parent" fields
  "unsetParent" -> SomeCommand . UnsetParent <$> goal "goal"
  "setState" -> SomeCommand <$> (SetState <$> explicitParseField parseGoalState fields "state" <*> goal "goal")
  unknown -> fail ("unknown command " <> show unknown)
  where
    goal = explicitParseField parseGoalId fields
