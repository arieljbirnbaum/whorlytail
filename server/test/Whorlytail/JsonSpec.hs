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
import Whorlytail.Generators (acceptedPlan, genCommands, showCommands)
import Whorlytail.Json
import Whorlytail.Plan

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Json"
    [ testProperty "a plan survives encodePlan and decodePlan" planRoundTrips,
      testCase "decodePlan re-checks the invariants" cyclicPlanIsRejected,
      testCase "decodePlan reports malformed input" malformedPlanIsReported
    ]

planRoundTrips :: Property
planRoundTrips = property $ do
  commands <- forAllWith showCommands (genCommands (Range.linear 0 80))
  let plan = fst (acceptedPlan commands)
  decodePlan (encodePlan plan) === Right plan

goalA, goalB :: GoalId
goalA = Uid (UUID.fromWords64 0 1)
goalB = Uid (UUID.fromWords64 0 2)

cyclicPlanIsRejected :: IO ()
cyclicPlanIsRejected =
  decodePlan cyclic @?= Left (InvalidPlan (CyclicBlocks (DependencyCycle [goalB `Blocks` goalA, goalA `Blocks` goalB])))
  where
    cyclic :: Value
    cyclic =
      object
        [ "goals" .= encodeGoals (Map.fromList [(goalA, (GoalData "A" "", NeedsAction)), (goalB, (GoalData "B" "", NeedsAction))]),
          "blocks" .= encodeBlocks (Map.fromList [(goalA, Set.singleton goalB), (goalB, Set.singleton goalA)]),
          "parents" .= encodeParents Map.empty
        ]

malformedPlanIsReported :: IO ()
malformedPlanIsReported = case decodePlan (object ["goals" .= ("nope" :: String)]) of
  Left (MalformedPlan _) -> pure ()
  other -> fail (show other)
