{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.BacklogCommandResult
  ( backlogCommandOutcome,
    encodeBatchRejection,
  )
where

import Data.Aeson (Value, object, (.=))
import Whorlytail.Backlog (GoalNotFoundError (..))
import Whorlytail.BacklogCommand (BacklogCommand (..), BatchRejection (..), CommandFailure (..))
import Whorlytail.Json

-- Left is the payload under "rejected"; Right is the 200 body.
backlogCommandOutcome :: GoalIds e -> BacklogCommand r -> r -> Either Value Value
backlogCommandOutcome ids command result = case command of
  SetGoal {} -> accepted
  RemoveGoal {} -> accepted
  AddDependencyEdge {} -> refused (either (encodeGoalNotFound ids) (encodeDependencyCycle ids)) result
  RemoveDependencyEdge {} -> accepted
  SetParent {} -> refused (either (encodeGoalNotFound ids) (encodeDependencyCycle ids)) result
  UnsetParent {} -> accepted
  SetState {} -> refused (encodeGoalNotFound ids) result
  Bulk {} -> refused (encodeBatchRejection ids) result
  where
    accepted = Right (encodeAccepted ())
    refused encodeRejection = either (Left . encodeRejection) (const (Right (encodeAccepted ())))

encodeBatchRejection :: GoalIds e -> BatchRejection -> Value
encodeBatchRejection ids rejection = case rejection of
  CommandFailed index failure -> object ["commandFailed" .= commandFailure ids index failure]
  InvalidFinalState err -> object ["invalidBacklog" .= encodeInvalidBacklog ids err]

commandFailure :: GoalIds e -> Int -> CommandFailure -> Value
commandFailure ids index failure =
  object $
    ["index" .= index]
      <> case failure of
        FailedGoalNotFound (GoalNotFound goalId) -> ["goalNotFound" .= renderGoalId ids goalId]
        NestedBulk -> ["nestedBulk" .= object []]
