module Whorlytail.Generators
  ( genCommands,
    showCommands,
    acceptedBacklog,
  )
where

import Data.UUID.Types qualified as UUID
import Hedgehog (Gen)
import Hedgehog.Gen qualified as Gen
import Hedgehog.Range qualified as Range
import Whorlytail.BacklogCommand
import Whorlytail.Json (plainGoalIds)
import Whorlytail.Backlog

genGoalId :: Gen GoalId
genGoalId = Uid . UUID.fromWords64 0 <$> Gen.word64 (Range.linear 1 5)

genEdge :: Gen DependencyEdge
genEdge = Blocks <$> genGoalId <*> genGoalId

genGoalState :: Gen GoalStatus
genGoalState = Gen.element [NeedsAction, InProgress, Completed, Cancelled]

genCommand :: Gen SomeBacklogCommand
genCommand =
  Gen.frequency
    [ (4, SomeBacklogCommand <$> (SetGoal <$> genGoalId <*> (GoalPayload <$> genText <*> genText))),
      (1, SomeBacklogCommand . RemoveGoal <$> genGoalId),
      (3, SomeBacklogCommand . AddDependencyEdge <$> genEdge),
      (1, SomeBacklogCommand . RemoveDependencyEdge <$> genEdge),
      (2, SomeBacklogCommand . SetParent <$> genEdge),
      (1, SomeBacklogCommand . UnsetParent <$> genGoalId),
      (2, SomeBacklogCommand <$> (SetState <$> genGoalState <*> genGoalId))
    ]
  where
    genText = Gen.text (Range.linear 0 6) Gen.alphaNum

genCommands :: Range.Range Int -> Gen [SomeBacklogCommand]
genCommands range = Gen.list range genCommand

showCommands :: [SomeBacklogCommand] -> String
showCommands = unlines . map (\(SomeBacklogCommand command) -> show (encodeBacklogCommand plainGoalIds command))

-- The backlog and the number of commands accepted along the way, folded purely
acceptedBacklog :: [SomeBacklogCommand] -> (Backlog, Int)
acceptedBacklog = foldl step (emptyBacklog, 0)
  where
    step (backlog, count) (SomeBacklogCommand command) = case snd (applyBacklogCommand command backlog) of
      Just backlog' -> (backlog', count + 1)
      Nothing -> (backlog, count)
