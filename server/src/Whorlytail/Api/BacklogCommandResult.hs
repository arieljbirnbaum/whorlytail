{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.BacklogCommandResult
  ( BacklogFailure (..),
    backlogCommandOutcome,
    encodeBatchRejection,
  )
where

import Data.Aeson (Value, object, (.=))
import Whorlytail.Backlog (GoalNotFoundError (..))
import Whorlytail.BacklogCommand (BacklogCommand (..), BatchRejection (..), CommandFailure (..))
import Whorlytail.Json

data BacklogFailure
  = Unprocessable Value
  | Conflict Value
  deriving (Eq, Show)

-- Left is a domain refusal. Right is the 200 body.
backlogCommandOutcome :: GoalIds e -> BacklogCommand r -> r -> Either BacklogFailure Value
backlogCommandOutcome ids command result = case command of
  SetGoal {} -> accepted
  RemoveGoal {} -> accepted
  AddDependencyEdge {} -> unprocessable (either (encodeGoalNotFound ids) (encodeDependencyCycle ids)) result
  RemoveDependencyEdge {} -> accepted
  SetParent {} -> unprocessable (either (encodeGoalNotFound ids) (encodeDependencyCycle ids)) result
  UnsetParent {} -> accepted
  SetState {} -> unprocessable (encodeGoalNotFound ids) result
  Bulk {} -> either (batchFailure ids) (const accepted) result
  where
    accepted = Right (encodeAccepted ())
    unprocessable encodeRejection = either (Left . Unprocessable . encodeRejection) (const accepted)

batchFailure :: GoalIds e -> BatchRejection -> Either BacklogFailure Value
batchFailure ids rejection = case rejection of
  CommandFailed {} -> Left (Conflict (encodeBatchRejection ids rejection))
  InvalidFinalState {} -> Left (Unprocessable (encodeBatchRejection ids rejection))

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
