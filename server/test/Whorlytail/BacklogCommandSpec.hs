{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.BacklogCommandSpec (tests) where

import Data.Aeson (Value (..), object, (.=))
import Data.Map.Strict qualified as Map
import Data.Set qualified as Set
import Data.Text qualified as Text
import Whorlytail.Json (DecodeError (..), decodeWith, plainGoalIds, renderGoalId)
import Data.UUID.Types qualified as UUID
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Whorlytail.BacklogCommand
import Whorlytail.Backlog

tests :: TestTree
tests =
  testGroup
    "Whorlytail.BacklogCommand"
    [ testCase "every command survives encode and decode" $ mapM_ roundTrips commands,
      testCase "a nested bulk does not parse" nestedBulkDoesNotParse,
      testCase "a bulk entry rejects an unexpected field" unexpectedEntryField,
      testCase "bulk applies every command, then checks the final backlog" bulkChecksTheFinalBacklog,
      testCase "a bulk that fails leaves no backlog" failedBulkAppliesNothing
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
    SomeBacklogCommand (SetState InProgress goalA),
    SomeBacklogCommand
      ( Bulk
          [ SomeBacklogCommand (SetGoal goalA GoalPayload {title = "write", description = "the draft"}),
            SomeBacklogCommand (AddDependencyEdge (goalA `Blocks` goalB))
          ]
      )
  ]

roundTrips :: SomeBacklogCommand -> IO ()
roundTrips (SomeBacklogCommand command) = case encodeBacklogCommand plainGoalIds command of
  Object fields -> case decodeWith (parseBacklogCommand plainGoalIds []) fields of
    Left err -> assertFailure (show err)
    Right (SomeBacklogCommand decoded) -> encodeBacklogCommand plainGoalIds decoded @?= encodeBacklogCommand plainGoalIds command
  other -> assertFailure ("not an object: " <> show other)

unexpectedEntryField :: IO ()
unexpectedEntryField = case object body of
  Object fields -> case decodeWith (parseBacklogCommand plainGoalIds []) fields of
    Left (MalformedJson message) -> assertBool message ("idempotencyKey" `Text.isInfixOf` Text.pack message)
    Left err -> assertFailure (show err)
    Right _ -> assertFailure "unexpected field was accepted"
  other -> assertFailure ("not an object: " <> show other)
  where
    body =
      [ "command" .= ("bulk" :: Text.Text),
        "commands"
          .= [ object
                 [ "command" .= ("setState" :: Text.Text),
                   "state" .= ("completed" :: Text.Text),
                   "goal" .= renderGoalId plainGoalIds goalA,
                   "version" .= (1 :: Int),
                   "idempotencyKey" .= ("inner" :: Text.Text)
                 ]
             ]
      ]

nestedBulkDoesNotParse :: IO ()
nestedBulkDoesNotParse = case encodeBacklogCommand plainGoalIds (Bulk [SomeBacklogCommand (Bulk [])]) of
  Object fields -> case decodeWith (parseBacklogCommand plainGoalIds []) fields of
    Left (MalformedJson message) -> assertBool message ("nested" `Text.isInfixOf` Text.pack message)
    Left err -> assertFailure (show err)
    Right _ -> assertFailure "nested bulk parsed"
  other -> assertFailure ("not an object: " <> show other)

bulkChecksTheFinalBacklog :: IO ()
bulkChecksTheFinalBacklog = do
  let start = setGoal goalB (named "B") (setGoal goalA (named "A") emptyBacklog)
  linked <- expectRight (addDependencyEdge (goalA `Blocks` goalB) start)
  assertBool "the reverse edge alone is refused" (isLeft (addDependencyEdge (goalB `Blocks` goalA) linked))
  case applyBacklogCommand rewire linked of
    (Right (), Just backlog) -> do
      blocks backlog @?= Map.singleton goalB (Set.singleton goalA)
      fmap snd (Map.lookup goalA (goals backlog)) @?= Just Completed
    other -> assertFailure (show other)
  where
    rewire =
      Bulk
        [ SomeBacklogCommand (AddDependencyEdge (goalB `Blocks` goalA)),
          SomeBacklogCommand (SetState Completed goalA),
          SomeBacklogCommand (RemoveDependencyEdge (goalA `Blocks` goalB))
        ]

failedBulkAppliesNothing :: IO ()
failedBulkAppliesNothing = do
  let start = setGoal goalA (named "A") emptyBacklog
      missing = Uid (UUID.fromWords64 0 9)
      batch =
        Bulk
          [ SomeBacklogCommand (SetGoal goalB (named "B")),
            SomeBacklogCommand (SetState Completed missing)
          ]
  case applyBacklogCommand batch start of
    (Left (CommandFailed 1 (FailedGoalNotFound (GoalNotFound goal))), Nothing) -> goal @?= missing
    other -> assertFailure (show other)
  case applyBacklogCommand (Bulk [SomeBacklogCommand (AddDependencyEdge (goalA `Blocks` goalA))]) start of
    (Left (InvalidFinalState (CyclicBlocks _)), Nothing) -> pure ()
    other -> assertFailure (show other)

named :: Text.Text -> GoalPayload
named text = GoalPayload {title = text, description = ""}

expectRight :: (Show e) => Either e a -> IO a
expectRight (Right value) = pure value
expectRight (Left err) = assertFailure (show err)

isLeft :: Either e a -> Bool
isLeft (Left _) = True
isLeft (Right _) = False
