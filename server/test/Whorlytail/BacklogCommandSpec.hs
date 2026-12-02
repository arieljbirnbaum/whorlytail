{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.BacklogCommandSpec (tests) where

import Data.Aeson (Value (..))
import Whorlytail.Json (decodeWith, plainGoalIds)
import Data.UUID.Types qualified as UUID
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertFailure, testCase, (@?=))
import Whorlytail.BacklogCommand
import Whorlytail.Backlog

tests :: TestTree
tests =
  testGroup
    "Whorlytail.BacklogCommand"
    [ testCase "every command survives encode and decode" $ mapM_ roundTrips commands
    ]

goalA, goalB :: GoalId
goalA = Uid (UUID.fromWords64 0 1)
goalB = Uid (UUID.fromWords64 maxBound 2)

commands :: [SomeBacklogCommand]
commands =
  [ SomeBacklogCommand (SetGoal goalA GoalPayload {title = "write", description = "the draft"}),
    SomeBacklogCommand (RemoveGoal goalA),
    SomeBacklogCommand (AddDependencyEdge (goalA `Blocks` goalB)),
    SomeBacklogCommand (RemoveDependencyEdge (goalA `Blocks` goalB)),
    SomeBacklogCommand (SetParent (goalA `Blocks` goalB)),
    SomeBacklogCommand (UnsetParent goalA),
    SomeBacklogCommand (SetState InProgress goalA)
  ]

roundTrips :: SomeBacklogCommand -> IO ()
roundTrips (SomeBacklogCommand command) = case encodeBacklogCommand plainGoalIds command of
  Object fields -> case decodeWith (parseBacklogCommand plainGoalIds) fields of
    Left err -> assertFailure (show err)
    Right (SomeBacklogCommand decoded) -> encodeBacklogCommand plainGoalIds decoded @?= encodeBacklogCommand plainGoalIds command
  other -> assertFailure ("not an object: " <> show other)
