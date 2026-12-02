{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.CommandSpec (tests) where

import Data.Aeson (Result (..), Value, fromJSON)
import Data.UUID.Types qualified as UUID
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertFailure, testCase, (@?=))
import Whorlytail.Api.Command
import Whorlytail.Plan

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Api.Command"
    [ testCase "every command survives encode and decode" $ mapM_ roundTrips commands
    ]

goalA, goalB :: GoalId
goalA = Uid (UUID.fromWords64 0 1)
goalB = Uid (UUID.fromWords64 maxBound 2)

commands :: [SomeCommand]
commands =
  [ SomeCommand (SetGoal goalA GoalData {title = "write", description = "the draft"}),
    SomeCommand (RemoveGoal goalA),
    SomeCommand (AddDependencyEdge (goalA `Blocks` goalB)),
    SomeCommand (RemoveDependencyEdge (goalA `Blocks` goalB)),
    SomeCommand (SetParent (goalA `Blocks` goalB)),
    SomeCommand (UnsetParent goalA),
    SomeCommand (SetState InProgress goalA)
  ]

roundTrips :: SomeCommand -> IO ()
roundTrips (SomeCommand command) = case fromJSON (encodeCommand command) of
  Error message -> assertFailure message
  Success (SomeCommand decoded) -> encodeCommand decoded @?= (encodeCommand command :: Value)
