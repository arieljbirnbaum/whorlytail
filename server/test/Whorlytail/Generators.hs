module Whorlytail.Generators
  ( genCommands,
    showCommands,
    acceptedPlan,
  )
where

import Data.UUID.Types qualified as UUID
import Hedgehog (Gen)
import Hedgehog.Gen qualified as Gen
import Hedgehog.Range qualified as Range
import Whorlytail.Command
import Whorlytail.Plan

genGoalId :: Gen GoalId
genGoalId = Uid . UUID.fromWords64 0 <$> Gen.word64 (Range.linear 1 5)

genEdge :: Gen DependencyEdge
genEdge = Blocks <$> genGoalId <*> genGoalId

genGoalState :: Gen GoalState
genGoalState = Gen.element [NeedsAction, InProgress, Completed, Cancelled]

genCommand :: Gen SomeCommand
genCommand =
  Gen.frequency
    [ (4, SomeCommand <$> (SetGoal <$> genGoalId <*> (GoalData <$> genText <*> genText))),
      (1, SomeCommand . RemoveGoal <$> genGoalId),
      (3, SomeCommand . AddDependencyEdge <$> genEdge),
      (1, SomeCommand . RemoveDependencyEdge <$> genEdge),
      (2, SomeCommand . SetParent <$> genEdge),
      (1, SomeCommand . UnsetParent <$> genGoalId),
      (2, SomeCommand <$> (SetState <$> genGoalState <*> genGoalId))
    ]
  where
    genText = Gen.text (Range.linear 0 6) Gen.alphaNum

genCommands :: Range.Range Int -> Gen [SomeCommand]
genCommands range = Gen.list range genCommand

showCommands :: [SomeCommand] -> String
showCommands = unlines . map (\(SomeCommand command) -> show (encodeCommand command))

-- The plan and the number of commands accepted along the way, folded purely
acceptedPlan :: [SomeCommand] -> (PlanState, Int)
acceptedPlan = foldl step (emptyPlan, 0)
  where
    step (plan, count) (SomeCommand command) = case snd (applyCommand command plan) of
      Just plan' -> (plan', count + 1)
      Nothing -> (plan, count)
