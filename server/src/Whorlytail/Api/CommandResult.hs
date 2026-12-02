{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.CommandResult
  ( encodeCommandResult,
  )
where

import Data.Aeson (Value)
import Whorlytail.Command (Command (..))
import Whorlytail.Json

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
