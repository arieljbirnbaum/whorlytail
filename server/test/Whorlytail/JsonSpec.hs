{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.JsonSpec (tests) where

import Data.Aeson (Value, object, (.=))
import Data.Map.Strict qualified as Map
import Data.Set qualified as Set
import Data.UUID.Types qualified as UUID
import Hedgehog (Property, forAllWith, property, (===))
import Hedgehog.Range qualified as Range
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (testCase, (@?=))
import Test.Tasty.Hedgehog (testProperty)
import Whorlytail.Generators (acceptedBacklog, genCommands, showCommands)
import Whorlytail.Json
import Whorlytail.Backlog

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Json"
    [ testProperty "a backlog survives encodeBacklog and decodeBacklog" backlogRoundTrips,
      testCase "decodeBacklog re-checks the invariants" cyclicPlanIsRejected,
      testCase "decodeBacklog reports malformed input" malformedPlanIsReported
    ]

backlogRoundTrips :: Property
backlogRoundTrips = property $ do
  commands <- forAllWith showCommands (genCommands (Range.linear 0 80))
  let backlog = fst (acceptedBacklog commands)
  decodeBacklog (encodeBacklog backlog) === Right backlog

goalA, goalB :: GoalId
goalA = Uid (UUID.fromWords64 0 1)
goalB = Uid (UUID.fromWords64 0 2)

cyclicPlanIsRejected :: IO ()
cyclicPlanIsRejected =
  decodeBacklog cyclic @?= Left (InvalidBacklog (CyclicBlocks (DependencyCycle [goalB `Blocks` goalA, goalA `Blocks` goalB])))
  where
    cyclic :: Value
    cyclic =
      object
        [ "goals" .= encodeGoals (Map.fromList [(goalA, (GoalPayload "A" "", NeedsAction)), (goalB, (GoalPayload "B" "", NeedsAction))]),
          "blocks" .= encodeBlocks (Map.fromList [(goalA, Set.singleton goalB), (goalB, Set.singleton goalA)]),
          "parents" .= encodeParents Map.empty
        ]

malformedPlanIsReported :: IO ()
malformedPlanIsReported = case decodeBacklog (object ["goals" .= ("nope" :: String)]) of
  Left (MalformedBacklog _) -> pure ()
  other -> fail (show other)
