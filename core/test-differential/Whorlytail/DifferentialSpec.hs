{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Differential tests: the Haskell core against the Lean spec run as a reference.
module Whorlytail.DifferentialSpec (tests) where

import Control.Monad (forM_)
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
        testProperty "agrees with the spec while no goal is finished" $
          withTests 300 (agreesWithSpec Strict reference unfinishedStatuses),
      withReference path $ \reference ->
        testProperty "agrees with the spec up to the known divergences" $
          withTests 1000 (agreesWithSpec UpToKnownDivergences reference allStatuses),
      -- Each pins both sides as they behave today, so resolving a divergence fails its test.
      testGroup "known divergences" [withReference path (divergence d) | d <- knownDivergences]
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

unfinishedStatuses :: [Core.GoalStatus]
unfinishedStatuses = [Core.NeedsAction, Core.InProgress]

allStatuses :: [Core.GoalStatus]
allStatuses = [Core.NeedsAction, Core.InProgress, Core.Completed, Core.Cancelled]

genCommand :: [Core.GoalStatus] -> Int -> Gen Command
genCommand statuses poolSize =
  Gen.frequency
    [ (4, SetGoal <$> index <*> genText <*> genText),
      (1, RemoveGoal <$> index),
      (5, AddDependencyEdge <$> index <*> index),
      (1, RemoveDependencyEdge <$> index <*> index),
      (3, SetParent <$> index <*> index),
      (1, UnsetParent <$> index),
      (3, SetStatus <$> Gen.element statuses <*> index)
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
  SetParent child parent -> case Core.setParent (g child `Core.Blocks` g parent) backlog of
    Right backlog' -> accepted backlog'
    Left (Left (Core.GoalNotFound missing)) -> rejected (GoalNotFound (uidOf pool missing))
    Left (Right (Left (Core.UnfinishedChild _))) -> rejected UnfinishedChild
    Left (Right (Right (Core.DependencyCycle edges))) -> (DependencyCycle, backlog, Just edges)
  UnsetParent i -> accepted (Core.unsetParent (g i) backlog)
  SetStatus status i -> case Core.setState status (g i) backlog of
    Right backlog' -> accepted backlog'
    Left (Left (Core.GoalNotFound missing)) -> rejected (GoalNotFound (uidOf pool missing))
    Left (Right (Core.UnfinishedChild _)) -> rejected UnfinishedChild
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
      canonicalNextGoals = sort (map uid (Set.toList (Core.nextGoals backlog)))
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

-- | 'UpToKnownDivergences' stops comparing at the first step that triggers a divergence
-- listed in docs/design/spec-conformance.md, and compares next goals only as far as the
-- known readiness divergence allows.
data Mode = Strict | UpToKnownDivergences
  deriving (Eq, Show)

agreesWithSpec :: Mode -> IO Reference -> [Core.GoalStatus] -> Property
agreesWithSpec mode getReference statuses = property $ do
  reference <- liftIO getReference
  pool <- forAll genPool
  commands <- forAll (Gen.list (Range.linear 10 60) (genCommand statuses (Map.size (toUuid pool))))
  liftIO (resetReference reference)
  replay mode reference pool Core.emptyBacklog (zip [0 :: Int ..] commands)

replay :: Mode -> Reference -> Pool -> Core.Backlog -> [(Int, Command)] -> PropertyT IO ()
replay _ _ _ _ [] = label "compared every step"
replay mode reference pool backlog ((step, command) : rest) = do
  let (coreOutcome, backlog', witness) = runCore pool command backlog
  referenceOutcome <- liftIO (runReference reference (toRefCommand command))
  referenceAfter <- liftIO (referenceState reference)
  annotate ("step " <> show step <> ": " <> show command)
  forM_ witness $ \edges -> forM_ (attemptedEdge pool command) $ \added -> do
    annotateShow edges
    assert (validCycle backlog added edges)
  case knownDivergence mode pool command coreOutcome backlog backlog' of
    Just name -> label ("stopped at " <> name)
    Nothing -> do
      label (outcomeLabel coreOutcome)
      case command of
        SetStatus status _ | Core.isFinished status, coreOutcome == Accepted -> label "some goal finished"
        _ -> pure ()
      coreOutcome === referenceOutcome
      let coreAfter = canonical pool backlog'
      if mode == UpToKnownDivergences && canonicalNextGoals coreAfter /= canonicalNextGoals referenceAfter
        then do
          label "D4 masked: next goals differ"
          assert (Set.fromList (canonicalNextGoals coreAfter) `Set.isSubsetOf` Set.fromList (canonicalNextGoals referenceAfter))
          coreAfter {canonicalNextGoals = []} === referenceAfter {canonicalNextGoals = []}
        else coreAfter === referenceAfter
      replay mode reference pool backlog' rest

outcomeLabel :: Outcome -> LabelName
outcomeLabel = \case
  Accepted -> "some command accepted"
  GoalNotFound _ -> "some command refused: goal not found"
  DependencyCycle -> "some command refused: cycle"
  UnfinishedChild -> "some command refused: unfinished child"

-- | Which known divergence, if any, this step triggers on the core side.
knownDivergence :: Mode -> Pool -> Command -> Outcome -> Core.Backlog -> Core.Backlog -> Maybe LabelName
knownDivergence Strict _ _ _ _ _ = Nothing
knownDivergence UpToKnownDivergences pool command coreOutcome before after = case (command, coreOutcome) of
  (SetParent _ _, UnfinishedChild) -> Just "D3: setParent under a finished parent"
  (SetStatus _ _, UnfinishedChild) -> Just "D2: reopening a child of a finished parent"
  (SetStatus status goal, Accepted)
    | Core.isFinished status,
      Map.delete (goalId pool goal) (Core.goals after) /= Map.delete (goalId pool goal) (Core.goals before) ->
        Just "D1: finishing a parent cancels its descendants"
  _ -> Nothing

-- Minimal repros of each known divergence, pinned as both sides behave today.

data Divergence = Divergence
  { divergenceName :: String,
    divergenceCommands :: [Command],
    coreResult :: (Outcome, CanonicalState),
    specResult :: (Outcome, CanonicalState)
  }

plainGoal :: Int -> Text -> CanonicalGoal
plainGoal uid = CanonicalGoal uid "" ""

state :: [CanonicalGoal] -> [(Int, Int)] -> [(Int, Int)] -> [Int] -> CanonicalState
state = CanonicalState

knownDivergences :: [Divergence]
knownDivergences =
  [ Divergence
      { divergenceName = "D1: finishing a parent cancels its unfinished children only in the core",
        divergenceCommands = [SetGoal 0 "" "", SetGoal 1 "" "", SetParent 1 0, SetStatus Core.Completed 0],
        coreResult = (Accepted, state [plainGoal 0 "completed", plainGoal 1 "cancelled"] [(1, 0)] [(1, 0)] []),
        specResult = (Accepted, state [plainGoal 0 "completed", plainGoal 1 "needsAction"] [(1, 0)] [(1, 0)] [1])
      },
    Divergence
      { divergenceName = "D2: reopening a child of a finished parent is refused only by the core",
        divergenceCommands =
          [ SetGoal 0 "" "",
            SetGoal 1 "" "",
            SetParent 1 0,
            SetStatus Core.Completed 1,
            SetStatus Core.Completed 0,
            SetStatus Core.NeedsAction 1
          ],
        coreResult = (UnfinishedChild, state [plainGoal 0 "completed", plainGoal 1 "completed"] [(1, 0)] [(1, 0)] []),
        specResult = (Accepted, state [plainGoal 0 "completed", plainGoal 1 "needsAction"] [(1, 0)] [(1, 0)] [1])
      },
    Divergence
      { divergenceName = "D3: an unfinished child under a finished parent is refused only by the core",
        divergenceCommands = [SetGoal 0 "" "", SetGoal 1 "" "", SetStatus Core.Completed 0, SetParent 1 0],
        coreResult = (UnfinishedChild, state [plainGoal 0 "completed", plainGoal 1 "needsAction"] [] [] [1]),
        specResult = (Accepted, state [plainGoal 0 "completed", plainGoal 1 "needsAction"] [(1, 0)] [(1, 0)] [1])
      },
    Divergence
      { divergenceName = "D4: a finished goal between two unfinished ones still blocks only in the core",
        divergenceCommands =
          [ SetGoal 0 "" "",
            SetGoal 1 "" "",
            SetGoal 2 "" "",
            AddDependencyEdge 0 1,
            AddDependencyEdge 1 2,
            SetStatus Core.Completed 1
          ],
        coreResult = (Accepted, state [plainGoal 0 "needsAction", plainGoal 1 "completed", plainGoal 2 "needsAction"] [(0, 1), (1, 2)] [] [0]),
        specResult = (Accepted, state [plainGoal 0 "needsAction", plainGoal 1 "completed", plainGoal 2 "needsAction"] [(0, 1), (1, 2)] [] [0, 2])
      }
  ]

divergence :: Divergence -> IO Reference -> TestTree
divergence d getReference = testCase (divergenceName d) $ do
  reference <- getReference
  let pool = mkPool [UUID.fromWords64 0 i | i <- [1 .. 3]]
      (coreOutcomes, coreFinal) = foldl step ([], Core.emptyBacklog) (divergenceCommands d)
      step (outcomes, backlog) command =
        let (outcome, backlog', _) = runCore pool command backlog in (outcomes <> [outcome], backlog')
  resetReference reference
  specOutcomes <- mapM (runReference reference . toRefCommand) (divergenceCommands d)
  specFinal <- referenceState reference
  (last coreOutcomes, canonical pool coreFinal) @?= coreResult d
  (last specOutcomes, specFinal) @?= specResult d
