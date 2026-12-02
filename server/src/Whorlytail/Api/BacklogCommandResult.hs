{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.BacklogCommandResult
  ( encodeBacklogCommandResult,
  )
where

import Data.Aeson (Value)
import Whorlytail.BacklogCommand (BacklogCommand (..))
import Whorlytail.Json

encodeBacklogCommandResult :: BacklogCommand r -> r -> Value
encodeBacklogCommandResult command = case command of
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
