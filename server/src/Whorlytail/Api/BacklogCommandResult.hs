{-# LANGUAGE GADTs #-}

module Whorlytail.Api.BacklogCommandResult
  ( encodeBacklogCommandResult,
  )
where

import Data.Aeson (Value)
import Whorlytail.BacklogCommand (BacklogCommand (..))
import Whorlytail.Json

encodeBacklogCommandResult :: GoalIds e -> BacklogCommand r -> r -> Value
encodeBacklogCommandResult ids command = case command of
  SetGoal {} -> encodeAccepted
  RemoveGoal {} -> encodeAccepted
  AddDependencyEdge {} -> encodeOutcome (either (encodeGoalNotFound ids) (encodeDependencyCycle ids)) encodeAccepted
  RemoveDependencyEdge {} -> encodeAccepted
  SetParent {} ->
    encodeOutcome
      (either (encodeGoalNotFound ids) (either (encodeUnfinishedChild ids) (encodeDependencyCycle ids)))
      encodeAccepted
  UnsetParent {} -> encodeAccepted
  SetState {} -> encodeOutcome (either (encodeGoalNotFound ids) (encodeUnfinishedChild ids)) encodeAccepted
