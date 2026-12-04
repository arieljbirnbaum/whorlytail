{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.JsonSpec (tests) where

import Data.Aeson (Value, object, (.=))
import Data.List (isInfixOf)
import Data.Map.Strict qualified as Map
import Data.Set qualified as Set
import Data.UUID.Types qualified as UUID
import Hedgehog (Property, forAllWith, property, (===))
import Hedgehog.Range qualified as Range
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Test.Tasty.Hedgehog (testProperty)
import Whorlytail.Generators (acceptedBacklog, genCommands, showCommands)
import Whorlytail.Json
import Whorlytail.Backlog

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Json"
    [ testProperty "a backlog survives encodeBacklog and decodeBacklog" backlogRoundTrips,
      testCase "decodeBacklog re-checks the invariants" cyclicBacklogIsRejected,
      testCase "decodeBacklog reports malformed input" malformedBacklogIsReported,
      testCase "decodeBacklog reports a non-canonical goal id" uppercaseIdIsReported,
      testCase "decodeBacklog rejects an unexpected field" unexpectedBacklogFieldIsRejected
    ]

backlogRoundTrips :: Property
backlogRoundTrips = property $ do
  commands <- forAllWith showCommands (genCommands (Range.linear 0 80))
  let backlog = fst (acceptedBacklog commands)
  decodeBacklog plainGoalIds (encodeBacklog plainGoalIds backlog) === Right backlog

goalA, goalB :: GoalId
goalA = Uid (UUID.fromWords64 0 1)
goalB = Uid (UUID.fromWords64 0 2)

cyclicBacklogIsRejected :: IO ()
cyclicBacklogIsRejected =
  decodeBacklog plainGoalIds cyclic @?= Left (InvalidBacklog (CyclicBlocks (DependencyCycle [goalB `Blocks` goalA, goalA `Blocks` goalB])))
  where
    cyclic :: Value
    cyclic =
      object
        [ "goals" .= encodeGoals plainGoalIds (Map.fromList [(goalA, (GoalPayload "A" "", NeedsAction)), (goalB, (GoalPayload "B" "", NeedsAction))]),
          "blocks" .= encodeBlocks plainGoalIds (Map.fromList [(goalA, Set.singleton goalB), (goalB, Set.singleton goalA)]),
          "parents" .= encodeParents plainGoalIds Map.empty
        ]

malformedBacklogIsReported :: IO ()
malformedBacklogIsReported = case decodeBacklog plainGoalIds (object ["goals" .= ("nope" :: String)]) of
  Left (UndecodableBacklog (MalformedJson _)) -> pure ()
  other -> fail (show other)

uppercaseIdIsReported :: IO ()
uppercaseIdIsReported =
  decodeBacklog plainGoalIds backlogWithUppercaseId
    @?= Left (UndecodableBacklog (BadId (NotACanonicalUuid "00000000-0000-0000-0000-00000000000A")))
  where
    backlogWithUppercaseId :: Value
    backlogWithUppercaseId =
      object
        [ "goals" .= [object ["goal" .= ("00000000-0000-0000-0000-00000000000A" :: String), "title" .= ("A" :: String), "description" .= ("" :: String), "state" .= ("needsAction" :: String)]],
          "blocks" .= ([] :: [Value]),
          "parents" .= ([] :: [Value])
        ]

unexpectedBacklogFieldIsRejected :: IO ()
unexpectedBacklogFieldIsRejected = do
  assertUnexpected (object ["goals" .= ([] :: [Value]), "blocks" .= ([] :: [Value]), "parents" .= ([] :: [Value]), "note" .= ("" :: String)])
  assertUnexpected
    ( object
        [ "goals"
            .= [ object
                   [ "goal" .= ("00000000-0000-0000-0000-000000000001" :: String),
                     "title" .= ("A" :: String),
                     "description" .= ("" :: String),
                     "state" .= ("needsAction" :: String),
                     "note" .= ("" :: String)
                   ]
               ],
          "blocks" .= ([] :: [Value]),
          "parents" .= ([] :: [Value])
        ]
    )
  where
    assertUnexpected value = case decodeBacklog plainGoalIds value of
      Left (UndecodableBacklog (MalformedJson message)) -> assertBool message ("unexpected" `isInfixOf` message)
      other -> assertFailure (show other)
