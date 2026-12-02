{-# LANGUAGE GADTs #-}

module Whorlytail.Api.BacklogCommandResult
  ( backlogCommandOutcome,
  )
where

import Data.Aeson (Value)
import Whorlytail.BacklogCommand (BacklogCommand (..))
import Whorlytail.Json

-- Left is the payload under "rejected"; Right is the 200 body.
backlogCommandOutcome :: GoalIds e -> BacklogCommand r -> r -> Either Value Value
backlogCommandOutcome ids command result = case command of
  SetGoal {} -> accepted
  RemoveGoal {} -> accepted
  AddDependencyEdge {} -> refused (either (encodeGoalNotFound ids) (encodeDependencyCycle ids)) result
  RemoveDependencyEdge {} -> accepted
  SetParent {} ->
    refused (either (encodeGoalNotFound ids) (either (encodeUnfinishedChild ids) (encodeDependencyCycle ids))) result
  UnsetParent {} -> accepted
  SetState {} -> refused (either (encodeGoalNotFound ids) (encodeUnfinishedChild ids)) result
  where
    accepted = Right (encodeAccepted ())
    refused encodeRejection = either (Left . encodeRejection) (const (Right (encodeAccepted ())))
