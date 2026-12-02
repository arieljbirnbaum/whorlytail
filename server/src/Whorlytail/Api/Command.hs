{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Command
  ( Command (..),
    SomeCommand (..),
    EdgeRejection,
    applyCommand,
    encodeCommandResult,
  )
where

import Data.Aeson (FromJSON (..), Object, Value, withObject, (.:))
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

applyCommand :: Command r -> PlanState -> (r, PlanState)
applyCommand command = case command of
  SetGoal goalId goalData -> total (setGoal goalId goalData)
  RemoveGoal goalId -> total (removeGoal goalId)
  AddDependencyEdge edge -> refusable (addDependencyEdge edge)
  RemoveDependencyEdge edge -> total (removeDependencyEdge edge)
  SetParent edge -> refusable (setParent edge)
  UnsetParent goalId -> total (unsetParent goalId)
  SetState goalState goalId -> refusable (setState goalState goalId)

total :: (PlanState -> PlanState) -> PlanState -> ((), PlanState)
total mutation plan = ((), mutation plan)

refusable :: (PlanState -> Either rejection PlanState) -> PlanState -> (Either rejection (), PlanState)
refusable mutation plan = case mutation plan of
  Left rejection -> (Left rejection, plan)
  Right plan' -> (Right (), plan')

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
