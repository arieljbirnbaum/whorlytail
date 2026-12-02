{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Differential tests: the Haskell core against the Lean spec run as a reference.
module Whorlytail.DifferentialSpec (tests) where

import Control.Monad (forM_, unless)
import Control.Monad.IO.Class (liftIO)
import Data.List (nub, sort)
import Data.Map.Strict (Map)
import Data.Map.Strict qualified as Map
import Data.Set qualified as Set
import Data.Text (Text)
import Data.UUID.Types (UUID)
import Data.UUID.Types qualified as UUID
import Hedgehog (Gen, LabelName, Property, PropertyT, annotate, annotateShow, assert, forAll, label, property, withTests, (===))
import Hedgehog.Gen qualified as Gen
import Hedgehog.Range qualified as Range
import Test.Tasty (TestTree, testGroup, withResource)
import Test.Tasty.HUnit (testCase, (@?=))
import Test.Tasty.Hedgehog (testProperty)
import Whorlytail.Backlog qualified as Core
import Whorlytail.Reference

tests :: FilePath -> TestTree
tests path =
  testGroup
    "differential"
    [ withReference path $ \reference ->
        testProperty "agrees with the spec on every step" $
          withTests 1000 (agreesWithSpec reference),
      testGroup "former divergences" [withReference path (agreement a) | a <- formerDivergences]
    ]

-- | Each test gets its own reference process, since a process holds a single backlog.
withReference :: FilePath -> (IO Reference -> TestTree) -> TestTree
withReference path = withResource (startReference path) stopReference

-- Commands over pool indices; the pool maps each index to a UUID.

data Command
  = SetGoal Int Text Text
  | RemoveGoal Int
  | AddDependencyEdge Int Int
  | RemoveDependencyEdge Int Int
  | SetParent Int Int
  | UnsetParent Int
  | SetStatus Core.GoalStatus Int
  deriving (Eq, Show)

-- | A bijection between reference uids @0 .. n-1@ and distinct Haskell UUIDs, in generated
-- order, so reference uid order says nothing about UUID order.
data Pool = Pool
  { toUuid :: Map Int UUID,
    fromUuid :: Map UUID Int
  }
  deriving (Show)

mkPool :: [UUID] -> Pool
mkPool uuids =
  let indexed = zip [0 ..] (nub uuids)
   in Pool {toUuid = Map.fromList indexed, fromUuid = Map.fromList [(u, i) | (i, u) <- indexed]}

goalId :: Pool -> Int -> Core.GoalId
goalId pool index = Core.Uid (toUuid pool Map.! index)

uidOf :: Pool -> Core.GoalId -> Int
uidOf pool (Core.Uid uuid) = fromUuid pool Map.! uuid

-- Generators

genUuid :: Gen UUID
genUuid = UUID.fromWords64 <$> Gen.word64 Range.constantBounded <*> Gen.word64 Range.constantBounded

genPool :: Gen Pool
genPool = mkPool <$> Gen.list (Range.linear 1 5) genUuid

genText :: Gen Text
genText = Gen.element ["", "Make dinner", "Wäsche \"falten\"", "line\nbreak", "🦝 tail"]

genCommand :: Int -> Gen Command
genCommand poolSize =
  Gen.frequency
    [ (4, SetGoal <$> index <*> genText <*> genText),
      (1, RemoveGoal <$> index),
      (5, AddDependencyEdge <$> index <*> index),
      (1, RemoveDependencyEdge <$> index <*> index),
      (3, SetParent <$> index <*> index),
      (1, UnsetParent <$> index),
      (3, SetStatus <$> Gen.element [Core.NeedsAction, Core.InProgress, Core.Completed, Core.Cancelled] <*> index)
    ]
  where
    index = Gen.int (Range.constant 0 (poolSize - 1))

-- Running a command through the Haskell core

statusName :: Core.GoalStatus -> Text
statusName = \case
  Core.NeedsAction -> "needsAction"
  Core.InProgress -> "inProgress"
  Core.Completed -> "completed"
  Core.Cancelled -> "cancelled"

-- | The outcome, the new backlog, and a cycle witness to check when the core reports one.
runCore :: Pool -> Command -> Core.Backlog -> (Outcome, Core.Backlog, Maybe [Core.DependencyEdge])
runCore pool command backlog = case command of
  SetGoal i title description -> accepted (Core.setGoal (g i) (Core.GoalPayload title description) backlog)
  RemoveGoal i -> accepted (Core.removeGoal (g i) backlog)
  AddDependencyEdge a b -> edgeResult (Core.addDependencyEdge (g a `Core.Blocks` g b) backlog)
  RemoveDependencyEdge a b -> accepted (Core.removeDependencyEdge (g a `Core.Blocks` g b) backlog)
  SetParent child parent -> edgeResult (Core.setParent (g child `Core.Blocks` g parent) backlog)
  UnsetParent i -> accepted (Core.unsetParent (g i) backlog)
  SetStatus status i -> case Core.setState status (g i) backlog of
    Right backlog' -> accepted backlog'
    Left (Core.GoalNotFound missing) -> rejected (GoalNotFound (uidOf pool missing))
  where
    g = goalId pool
    accepted backlog' = (Accepted, backlog', Nothing)
    rejected outcome = (outcome, backlog, Nothing)
    edgeResult = \case
      Right backlog' -> accepted backlog'
      Left (Left (Core.GoalNotFound missing)) -> rejected (GoalNotFound (uidOf pool missing))
      Left (Right (Core.DependencyCycle edges)) -> (DependencyCycle, backlog, Just edges)

toRefCommand :: Command -> RefCommand
toRefCommand = \case
  SetGoal i title description -> RefSetGoal i title description
  RemoveGoal i -> RefRemoveGoal i
  AddDependencyEdge a b -> RefAddDependencyEdge a b
  RemoveDependencyEdge a b -> RefRemoveDependencyEdge a b
  SetParent child parent -> RefSetParent child parent
  UnsetParent i -> RefUnsetParent i
  SetStatus status i -> RefSetStatus (statusName status) i

canonical :: Pool -> Core.Backlog -> CanonicalState
canonical pool backlog =
  CanonicalState
    { canonicalGoals =
        sort
          [ CanonicalGoal (uid goal) (Core.title payload) (Core.description payload) (statusName status)
          | (goal, (payload, status)) <- Map.toList (Core.goals backlog)
          ],
      canonicalBlocks =
        sort
          [ (uid blocker, uid blocked)
          | (blocker, blockedSet) <- Map.toList (Core.blocks backlog),
            blocked <- Set.toList blockedSet
          ],
      canonicalParents = sort [(uid child, uid parent) | (child, parent) <- Map.toList (Core.parents backlog)],
      canonicalNextGoals = sort (map uid (Set.toList (Core.nextGoals backlog))),
      canonicalFinishedWithUnfinishedChild = sort (map uid (Set.toList (Core.finishedWithUnfinishedChild backlog)))
    }
  where
    uid = uidOf pool

-- | A reported cycle must close and use only existing edges plus the one being added.
validCycle :: Core.Backlog -> Core.DependencyEdge -> [Core.DependencyEdge] -> Bool
validCycle backlog added edges =
  not (null edges)
    && and (zipWith (\(_ `Core.Blocks` to) (from `Core.Blocks` _) -> to == from) edges (drop 1 edges ++ take 1 edges))
    && all present edges
  where
    present edge@(from `Core.Blocks` to) =
      edge == added || Set.member to (Map.findWithDefault Set.empty from (Core.blocks backlog))

attemptedEdge :: Pool -> Command -> Maybe Core.DependencyEdge
attemptedEdge pool = \case
  AddDependencyEdge a b -> Just (goalId pool a `Core.Blocks` goalId pool b)
  SetParent child parent -> Just (goalId pool child `Core.Blocks` goalId pool parent)
  _ -> Nothing

-- The properties

agreesWithSpec :: IO Reference -> Property
agreesWithSpec getReference = property $ do
  reference <- liftIO getReference
  pool <- forAll genPool
  commands <- forAll (Gen.list (Range.linear 10 60) (genCommand (Map.size (toUuid pool))))
  liftIO (resetReference reference)
  replay reference pool Core.emptyBacklog (zip [0 :: Int ..] commands)

-- | Run each command through both sides, comparing the outcome and the whole state after it.
replay :: Reference -> Pool -> Core.Backlog -> [(Int, Command)] -> PropertyT IO ()
replay _ _ _ [] = pure ()
replay reference pool backlog ((step, command) : rest) = do
  let (coreOutcome, backlog', witness) = runCore pool command backlog
  referenceOutcome <- liftIO (runReference reference (toRefCommand command))
  referenceAfter <- liftIO (referenceState reference)
  annotate ("step " <> show step <> ": " <> show command)
  forM_ witness $ \edges -> forM_ (attemptedEdge pool command) $ \added -> do
    annotateShow edges
    assert (validCycle backlog added edges)
  label (outcomeLabel coreOutcome)
  let coreAfter = canonical pool backlog'
  case command of
    SetStatus status _ | Core.isFinished status, coreOutcome == Accepted -> label "some goal finished"
    _ -> pure ()
  unless (null (canonicalFinishedWithUnfinishedChild coreAfter)) $
    label "some finished goal had an unfinished child"
  coreOutcome === referenceOutcome
  coreAfter === referenceAfter
  replay reference pool backlog' rest

outcomeLabel :: Outcome -> LabelName
outcomeLabel = \case
  Accepted -> "some command accepted"
  GoalNotFound _ -> "some command refused: goal not found"
  DependencyCycle -> "some command refused: cycle"

-- The four cases where the core used to diverge from the spec, as agreement tests.

data Agreement = Agreement
  { agreementName :: String,
    agreementCommands :: [Command],
    expected :: (Outcome, CanonicalState)
  }

plainGoal :: Int -> Text -> CanonicalGoal
plainGoal uid = CanonicalGoal uid "" ""

formerDivergences :: [Agreement]
formerDivergences =
  [ Agreement
      { agreementName = "D1: finishing a parent leaves its unfinished children alone",
        agreementCommands = [SetGoal 0 "" "", SetGoal 1 "" "", SetParent 1 0, SetStatus Core.Completed 0],
        expected = (Accepted, CanonicalState [plainGoal 0 "completed", plainGoal 1 "needsAction"] [(1, 0)] [(1, 0)] [1] [0])
      },
    Agreement
      { agreementName = "D2: a child of a finished parent can be reopened",
        agreementCommands =
          [ SetGoal 0 "" "",
            SetGoal 1 "" "",
            SetParent 1 0,
            SetStatus Core.Completed 1,
            SetStatus Core.Completed 0,
            SetStatus Core.NeedsAction 1
          ],
        expected = (Accepted, CanonicalState [plainGoal 0 "completed", plainGoal 1 "needsAction"] [(1, 0)] [(1, 0)] [1] [0])
      },
    Agreement
      { agreementName = "D3: an unfinished child can be put under a finished parent",
        agreementCommands = [SetGoal 0 "" "", SetGoal 1 "" "", SetStatus Core.Completed 0, SetParent 1 0],
        expected = (Accepted, CanonicalState [plainGoal 0 "completed", plainGoal 1 "needsAction"] [(1, 0)] [(1, 0)] [1] [0])
      },
    Agreement
      { agreementName = "D4: a finished goal between two unfinished ones blocks nothing",
        agreementCommands =
          [ SetGoal 0 "" "",
            SetGoal 1 "" "",
            SetGoal 2 "" "",
            AddDependencyEdge 0 1,
            AddDependencyEdge 1 2,
            SetStatus Core.Completed 1
          ],
        expected =
          ( Accepted,
            CanonicalState
              [plainGoal 0 "needsAction", plainGoal 1 "completed", plainGoal 2 "needsAction"]
              [(0, 1), (1, 2)]
              []
              [0, 2]
              []
          )
      }
  ]

agreement :: Agreement -> IO Reference -> TestTree
agreement a getReference = testCase (agreementName a) $ do
  reference <- getReference
  let pool = mkPool [UUID.fromWords64 0 i | i <- [1 .. 3]]
      (coreOutcomes, coreFinal) = foldl step ([], Core.emptyBacklog) (agreementCommands a)
      step (outcomes, backlog) command =
        let (outcome, backlog', _) = runCore pool command backlog in (outcomes <> [outcome], backlog')
  resetReference reference
  specOutcomes <- mapM (runReference reference . toRefCommand) (agreementCommands a)
  specFinal <- referenceState reference
  (last coreOutcomes, canonical pool coreFinal) @?= expected a
  (last specOutcomes, specFinal) @?= expected a
