{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Differential tests: the Haskell core against the Lean plan reference.
module Whorlytail.DifferentialSpec (tests) where

import Control.Monad (forM_)
import Control.Monad.IO.Class (liftIO)
import Data.List (nub, sort)
import Data.Map.Strict (Map)
import Data.Map.Strict qualified as Map
import Data.Set qualified as Set
import Data.Text (Text)
import Data.Time.Clock.POSIX (posixSecondsToUTCTime, utcTimeToPOSIXSeconds)
import Data.UUID.Types (UUID)
import Data.UUID.Types qualified as UUID
import Hedgehog (Gen, LabelName, Property, PropertyT, annotate, annotateShow, assert, forAll, label, property, withTests, (===))
import Hedgehog.Gen qualified as Gen
import Hedgehog.Range qualified as Range
import Test.Tasty (TestTree, testGroup, withResource)
import Test.Tasty.HUnit (assertFailure, testCase, (@?=))
import Test.Tasty.Hedgehog (testProperty)
import Whorlytail.Backlog qualified as Backlog
import Whorlytail.Plan qualified as Plan
import Whorlytail.Reference
import Whorlytail.Time (DateTime (..), Zoned (..), resolve)
import Whorlytail.Time.Zone (ZoneName, parseZoneName)

tests :: FilePath -> TestTree
tests path =
  testGroup
    "differential"
    [ withReference path $ \reference ->
        testProperty "agrees with the spec on every step" $
          withTests 1000 (agreesWithSpec reference),
      testGroup "parent and status" [withReference path (agreement a) | a <- parentStatusCases],
      testGroup "plan" [withReference path (agreement a) | a <- planCases]
    ]

-- | Each test gets its own reference process, since a process holds a single plan.
withReference :: FilePath -> (IO Reference -> TestTree) -> TestTree
withReference path = withResource (startReference path) stopReference

-- Commands over pool indices; the pool maps each index to a UUID.
-- Instant bounds are integers (seconds), matching the Lean reference domain.

data Command
  = SetGoal Int Text Text
  | RemoveGoal Int
  | AddDependencyEdge Int Int
  | RemoveDependencyEdge Int Int
  | SetParent Int Int
  | UnsetParent Int
  | SetStatus Backlog.GoalStatus Int
  | AddTrack Int Int
  | RemoveTrack Int
  | MoveTrack Int Int
  | AddCycle Int Int Integer Integer
  | RemoveCycle Int
  | SetCycleInterval Int Integer Integer
  | MoveCycle Int Int
  | SetSchedule Int Int
  | UnsetSchedule Int
  | SetDue Int Integer
  | UnsetDue Int
  deriving (Eq, Show)

-- | A bijection between reference uids @0 .. n-1@ and distinct Haskell UUIDs.
data Pool = Pool
  { toUuid :: Map Int UUID,
    fromUuid :: Map UUID Int
  }
  deriving (Show)

mkPool :: [UUID] -> Pool
mkPool uuids =
  let indexed = zip [0 ..] (nub uuids)
   in Pool {toUuid = Map.fromList indexed, fromUuid = Map.fromList [(u, i) | (i, u) <- indexed]}

goalId :: Pool -> Int -> Backlog.GoalId
goalId pool index = Backlog.Uid (toUuid pool Map.! index)

trackId :: Pool -> Int -> Plan.TrackId
trackId pool index = Backlog.Uid (toUuid pool Map.! index)

cid :: Pool -> Int -> Plan.CycleId
cid pool index = Backlog.Uid (toUuid pool Map.! index)

uidOf :: Pool -> Backlog.Uid a -> Int
uidOf pool (Backlog.Uid uuid) = fromUuid pool Map.! uuid

-- | UTC from the pinned tz database (Lean Instant ℤ maps to Fixed DateTime here).
requireUtc :: IO ZoneName
requireUtc = either (assertFailure . show) pure (parseZoneName "UTC")

instantDateTime :: ZoneName -> Integer -> DateTime
instantDateTime zone n =
  Fixed (Zoned (posixSecondsToUTCTime (fromInteger n)) zone)

dateTimeInstant :: DateTime -> Integer
dateTimeInstant =
  floor . toRational . utcTimeToPOSIXSeconds . zonedInstant . resolve

-- Generators

genUuid :: Gen UUID
genUuid = UUID.fromWords64 <$> Gen.word64 Range.constantBounded <*> Gen.word64 Range.constantBounded

genPool :: Gen Pool
genPool = mkPool <$> Gen.list (Range.linear 2 6) genUuid

genText :: Gen Text
genText = Gen.element ["", "Make dinner", "Wäsche \"falten\"", "line\nbreak", "🦝 tail"]

genInstant :: Gen Integer
genInstant = Gen.integral (Range.linear (-1000) 1000)

genCommand :: Int -> Gen Command
genCommand poolSize =
  Gen.frequency
    [ (4, SetGoal <$> index <*> genText <*> genText),
      (1, RemoveGoal <$> index),
      (4, AddDependencyEdge <$> index <*> index),
      (1, RemoveDependencyEdge <$> index <*> index),
      (2, SetParent <$> index <*> index),
      (1, UnsetParent <$> index),
      (2, SetStatus <$> Gen.element [Backlog.NeedsAction, Backlog.InProgress, Backlog.Completed, Backlog.Cancelled] <*> index),
      (3, AddTrack <$> index <*> Gen.int (Range.constant 0 poolSize)),
      (1, RemoveTrack <$> index),
      (2, MoveTrack <$> index <*> Gen.int (Range.constant 0 poolSize)),
      (3, AddCycle <$> index <*> index <*> genInstant <*> genInstant),
      (1, RemoveCycle <$> index),
      (2, SetCycleInterval <$> index <*> genInstant <*> genInstant),
      (2, MoveCycle <$> index <*> index),
      (3, SetSchedule <$> index <*> index),
      (1, UnsetSchedule <$> index),
      (2, SetDue <$> index <*> genInstant),
      (1, UnsetDue <$> index)
    ]
  where
    index = Gen.int (Range.constant 0 (poolSize - 1))

statusName :: Backlog.GoalStatus -> Text
statusName = \case
  Backlog.NeedsAction -> "needsAction"
  Backlog.InProgress -> "inProgress"
  Backlog.Completed -> "completed"
  Backlog.Cancelled -> "cancelled"

finishedStatus :: Backlog.GoalStatus -> Bool
finishedStatus Backlog.Completed = True
finishedStatus Backlog.Cancelled = True
finishedStatus Backlog.NeedsAction = False
finishedStatus Backlog.InProgress = False

runCore :: ZoneName -> Pool -> Command -> Plan.Plan -> (Outcome, Plan.Plan, Maybe [Backlog.DependencyEdge])
runCore zone pool command plan = case command of
  SetGoal i title description ->
    accepted (Plan.withBacklog (Backlog.setGoal (g i) (Backlog.GoalPayload title description)) plan)
  RemoveGoal i -> accepted (Plan.removeGoalFromPlan (g i) plan)
  AddDependencyEdge a b ->
    edgeResult (Plan.withBacklogE (Backlog.addDependencyEdge (g a `Backlog.Blocks` g b)) plan)
  RemoveDependencyEdge a b ->
    accepted (Plan.withBacklog (Backlog.removeDependencyEdge (g a `Backlog.Blocks` g b)) plan)
  SetParent child parent ->
    edgeResult (Plan.withBacklogE (Backlog.setParent (g child `Backlog.Blocks` g parent)) plan)
  UnsetParent i -> accepted (Plan.withBacklog (Backlog.unsetParent (g i)) plan)
  SetStatus status i -> case Plan.withBacklogE (Backlog.setState status (g i)) plan of
    Right plan' -> accepted plan'
    Left (Backlog.GoalNotFound missing) -> rejected (GoalNotFound (uidOf pool missing))
  AddTrack i index -> case Plan.addTrack (t i) index plan of
    Right plan' -> accepted plan'
    Left (Plan.TrackIndexInvalid bad) -> rejected (TrackIndexInvalid bad)
  RemoveTrack i -> case Plan.removeTrack (t i) plan of
    Right plan' -> accepted plan'
    Left (Plan.TrackNotEmpty track) -> rejected (TrackNotEmpty (uidOf pool track))
  MoveTrack i index -> case Plan.moveTrack (t i) index plan of
    Right plan' -> accepted plan'
    Left (Left (Plan.TrackNotFound track)) -> rejected (TrackNotFound (uidOf pool track))
    Left (Right (Plan.TrackIndexInvalid bad)) -> rejected (TrackIndexInvalid bad)
  AddCycle trackI cycleI start end ->
    case Plan.addCycle (t trackI) (c cycleI) (Plan.CycleInterval (instantDateTime zone start) (instantDateTime zone end)) plan of
      Right plan' -> accepted plan'
      Left (Left (Plan.TrackNotFound track)) -> rejected (TrackNotFound (uidOf pool track))
      Left (Right (Left (Plan.CycleIntervalInvalid _))) -> rejected (CycleIntervalInvalid start end)
      Left (Right (Right (Left (Plan.CycleAlreadyExists existingCycle)))) ->
        rejected (CycleAlreadyExists (uidOf pool existingCycle))
      Left (Right (Right (Right (Plan.CycleOverlap track (existing, _) (attempted, _))))) ->
        rejected (CycleOverlap (uidOf pool track) (uidOf pool existing) (uidOf pool attempted))
  RemoveCycle i -> accepted (Plan.removeCycle (c i) plan)
  SetCycleInterval i start end ->
    case Plan.setCycleInterval (c i) (Plan.CycleInterval (instantDateTime zone start) (instantDateTime zone end)) plan of
      Right plan' -> accepted plan'
      Left (Left (Plan.CycleNotFound missingCycle)) -> rejected (CycleNotFound (uidOf pool missingCycle))
      Left (Right (Left (Plan.CycleIntervalInvalid _))) -> rejected (CycleIntervalInvalid start end)
      Left (Right (Right (Plan.CycleOverlap track (existing, _) (attempted, _)))) ->
        rejected (CycleOverlap (uidOf pool track) (uidOf pool existing) (uidOf pool attempted))
  MoveCycle cycleI trackI -> case Plan.moveCycle (c cycleI) (t trackI) plan of
    Right plan' -> accepted plan'
    Left (Left (Plan.CycleNotFound missingCycle)) -> rejected (CycleNotFound (uidOf pool missingCycle))
    Left (Right (Left (Plan.TrackNotFound track))) -> rejected (TrackNotFound (uidOf pool track))
    Left (Right (Right (Plan.CycleOverlap track (existing, _) (attempted, _)))) ->
      rejected (CycleOverlap (uidOf pool track) (uidOf pool existing) (uidOf pool attempted))
  SetSchedule goalI cycleI -> case Plan.setSchedule (g goalI) (c cycleI) plan of
    Right plan' -> accepted plan'
    Left (Left (Backlog.GoalNotFound missing)) -> rejected (GoalNotFound (uidOf pool missing))
    Left (Right (Plan.CycleNotFound missingCycle)) -> rejected (CycleNotFound (uidOf pool missingCycle))
  UnsetSchedule i -> accepted (Plan.unsetSchedule (g i) plan)
  SetDue i due -> case Plan.setDue (g i) (instantDateTime zone due) plan of
    Right plan' -> accepted plan'
    Left (Backlog.GoalNotFound missing) -> rejected (GoalNotFound (uidOf pool missing))
  UnsetDue i -> accepted (Plan.unsetDue (g i) plan)
  where
    g = goalId pool
    t = trackId pool
    c = cid pool
    accepted plan' = (Accepted, plan', Nothing)
    rejected outcome = (outcome, plan, Nothing)
    edgeResult = \case
      Right plan' -> accepted plan'
      Left (Left (Backlog.GoalNotFound missing)) -> rejected (GoalNotFound (uidOf pool missing))
      Left (Right (Backlog.DependencyCycle edges)) -> (DependencyCycle, plan, Just edges)

toRefCommand :: Command -> RefCommand
toRefCommand = \case
  SetGoal i title description -> RefSetGoal i title description
  RemoveGoal i -> RefRemoveGoal i
  AddDependencyEdge a b -> RefAddDependencyEdge a b
  RemoveDependencyEdge a b -> RefRemoveDependencyEdge a b
  SetParent child parent -> RefSetParent child parent
  UnsetParent i -> RefUnsetParent i
  SetStatus status i -> RefSetStatus (statusName status) i
  AddTrack i index -> RefAddTrack i index
  RemoveTrack i -> RefRemoveTrack i
  MoveTrack i index -> RefMoveTrack i index
  AddCycle trackIdx cycleIdx start end -> RefAddCycle trackIdx cycleIdx start end
  RemoveCycle i -> RefRemoveCycle i
  SetCycleInterval i start end -> RefSetCycleInterval i start end
  MoveCycle cycleIdx trackIdx -> RefMoveCycle cycleIdx trackIdx
  SetSchedule goalIdx cycleIdx -> RefSetSchedule goalIdx cycleIdx
  UnsetSchedule i -> RefUnsetSchedule i
  SetDue i due -> RefSetDue i due
  UnsetDue i -> RefUnsetDue i

canonical :: Pool -> Plan.Plan -> CanonicalState
canonical pool plan =
  CanonicalState
    { canonicalGoals =
        sort
          [ CanonicalGoal (uid goal) (statusName status)
          | (goal, (_payload, status)) <- Map.toList (Backlog.goals (Plan.planBacklog plan))
          ],
      canonicalBlocks =
        sort
          [ (uid blocker, uid blocked)
          | (blocker, blockedSet) <- Map.toList (Backlog.blocks (Plan.planBacklog plan)),
            blocked <- Set.toList blockedSet
          ],
      canonicalParents =
        sort
          [ (uid child, uid parent)
          | (child, parent) <- Map.toList (Backlog.parents (Plan.planBacklog plan))
          ],
      canonicalTracks = map uid (Plan.tracks plan),
      canonicalCycles =
        sort
          [ CanonicalCycle (uid cUid) (uid tUid) (dateTimeInstant start) (dateTimeInstant end)
          | (cUid, (tUid, Plan.CycleInterval start end)) <- Map.toList (Plan.cycleMap plan)
          ],
      canonicalSchedule =
        sort
          [ (uid gUid, uid cUid)
          | (gUid, cUid) <- Map.toList (Plan.scheduleMap plan)
          ],
      canonicalDues =
        sort
          [ CanonicalDue (uid goal) (dateTimeInstant due)
          | (goal, due) <- Map.toList (Plan.dueMap plan)
          ]
    }
  where
    uid = uidOf pool

-- | A reported cycle must close and use only existing edges plus the one being added.
validCycle :: Backlog.Backlog -> Backlog.DependencyEdge -> [Backlog.DependencyEdge] -> Bool
validCycle backlog added edges =
  not (null edges)
    && and (zipWith (\(_ `Backlog.Blocks` to) (from `Backlog.Blocks` _) -> to == from) edges (drop 1 edges ++ take 1 edges))
    && all present edges
  where
    present edge@(from `Backlog.Blocks` to) =
      edge == added || Set.member to (Map.findWithDefault Set.empty from (Backlog.blocks backlog))

attemptedEdge :: Pool -> Command -> Maybe Backlog.DependencyEdge
attemptedEdge pool = \case
  AddDependencyEdge a b -> Just (goalId pool a `Backlog.Blocks` goalId pool b)
  SetParent child parent -> Just (goalId pool child `Backlog.Blocks` goalId pool parent)
  _ -> Nothing

agreesWithSpec :: IO Reference -> Property
agreesWithSpec getReference = property $ do
  reference <- liftIO getReference
  zone <- liftIO requireUtc
  pool <- forAll genPool
  commands <- forAll (Gen.list (Range.linear 10 60) (genCommand (Map.size (toUuid pool))))
  liftIO (resetReference reference)
  replay reference zone pool Plan.emptyPlan (zip [0 :: Int ..] commands)

replay :: Reference -> ZoneName -> Pool -> Plan.Plan -> [(Int, Command)] -> PropertyT IO ()
replay _ _ _ _ [] = pure ()
replay reference zone pool plan ((step, command) : rest) = do
  let (coreOutcome, plan', witness) = runCore zone pool command plan
  referenceOutcome <- liftIO (runReference reference (toRefCommand command))
  referenceAfter <- liftIO (referenceState reference)
  annotate ("step " <> show step <> ": " <> show command)
  forM_ witness $ \edges -> forM_ (attemptedEdge pool command) $ \added -> do
    annotateShow edges
    assert (validCycle (Plan.planBacklog plan) added edges)
  label (outcomeLabel coreOutcome)
  let coreAfter = canonical pool plan'
  case command of
    SetGoal index title description
      | coreOutcome == Accepted ->
          case Map.lookup (goalId pool index) (Backlog.goals (Plan.planBacklog plan')) of
            Just (Backlog.GoalPayload storedTitle storedDescription, status) -> do
              storedTitle === title
              storedDescription === description
              case Map.lookup (goalId pool index) (Backlog.goals (Plan.planBacklog plan)) of
                Just (_, previous) -> status === previous
                Nothing -> status === Backlog.NeedsAction
            Nothing -> do
              annotate "setGoal was accepted but stored no goal"
              assert False
    SetStatus status _ | finishedStatus status && coreOutcome == Accepted -> label "some goal finished"
    AddTrack {} | coreOutcome == Accepted -> label "some track added"
    AddCycle {} | coreOutcome == Accepted -> label "some cycle added"
    SetSchedule {} | coreOutcome == Accepted -> label "some schedule set"
    SetDue {} | coreOutcome == Accepted -> label "some due set"
    _ -> pure ()
  coreOutcome === referenceOutcome
  coreAfter === referenceAfter
  replay reference zone pool plan' rest

outcomeLabel :: Outcome -> LabelName
outcomeLabel = \case
  Accepted -> "some command accepted"
  GoalNotFound _ -> "some command refused: goal not found"
  DependencyCycle -> "some command refused: cycle"
  TrackNotFound _ -> "some command refused: track not found"
  CycleNotFound _ -> "some command refused: cycle not found"
  CycleIntervalInvalid _ _ -> "some command refused: cycle interval invalid"
  CycleOverlap {} -> "some command refused: cycle overlap"
  CycleAlreadyExists _ -> "some command refused: cycle already exists"
  TrackIndexInvalid _ -> "some command refused: track index invalid"
  TrackNotEmpty _ -> "some command refused: track not empty"

data Agreement = Agreement
  { agreementName :: String,
    agreementCommands :: [Command],
    expected :: (Outcome, CanonicalState)
  }

plainGoal :: Int -> Text -> CanonicalGoal
plainGoal = CanonicalGoal

emptyPlanState :: [CanonicalGoal] -> [(Int, Int)] -> [(Int, Int)] -> CanonicalState
emptyPlanState goals blocks parents =
  CanonicalState goals blocks parents [] [] [] []

parentStatusCases :: [Agreement]
parentStatusCases =
  [ Agreement
      { agreementName = "finishing a parent leaves its unfinished children alone",
        agreementCommands = [SetGoal 0 "" "", SetGoal 1 "" "", SetParent 1 0, SetStatus Backlog.Completed 0],
        expected =
          ( Accepted,
            emptyPlanState
              [plainGoal 0 "completed", plainGoal 1 "needsAction"]
              [(1, 0)]
              [(1, 0)]
          )
      },
    Agreement
      { agreementName = "a child of a finished parent can be reopened",
        agreementCommands =
          [ SetGoal 0 "" "",
            SetGoal 1 "" "",
            SetParent 1 0,
            SetStatus Backlog.Completed 1,
            SetStatus Backlog.Completed 0,
            SetStatus Backlog.NeedsAction 1
          ],
        expected =
          ( Accepted,
            emptyPlanState
              [plainGoal 0 "completed", plainGoal 1 "needsAction"]
              [(1, 0)]
              [(1, 0)]
          )
      },
    Agreement
      { agreementName = "an unfinished child can be put under a finished parent",
        agreementCommands = [SetGoal 0 "" "", SetGoal 1 "" "", SetStatus Backlog.Completed 0, SetParent 1 0],
        expected =
          ( Accepted,
            emptyPlanState
              [plainGoal 0 "completed", plainGoal 1 "needsAction"]
              [(1, 0)]
              [(1, 0)]
          )
      }
  ]

planCases :: [Agreement]
planCases =
  [ Agreement
      { agreementName = "add track, cycle, schedule and due",
        agreementCommands =
          [ AddTrack 0 0,
            AddCycle 0 1 0 7,
            SetGoal 2 "" "",
            SetSchedule 2 1,
            SetDue 2 5
          ],
        expected =
          ( Accepted,
            CanonicalState
              { canonicalGoals = [plainGoal 2 "needsAction"],
                canonicalBlocks = [],
                canonicalParents = [],
                canonicalTracks = [0],
                canonicalCycles = [CanonicalCycle 1 0 0 7],
                canonicalSchedule = [(2, 1)],
                canonicalDues = [CanonicalDue 2 5]
              }
          )
      },
    Agreement
      { agreementName = "removeCycle clears schedule; removeTrack refuses while non-empty",
        agreementCommands =
          [ AddTrack 0 0,
            AddCycle 0 1 0 7,
            SetGoal 2 "" "",
            SetSchedule 2 1,
            RemoveTrack 0
          ],
        expected =
          ( TrackNotEmpty 0,
            CanonicalState
              { canonicalGoals = [plainGoal 2 "needsAction"],
                canonicalBlocks = [],
                canonicalParents = [],
                canonicalTracks = [0],
                canonicalCycles = [CanonicalCycle 1 0 0 7],
                canonicalSchedule = [(2, 1)],
                canonicalDues = []
              }
          )
      },
    Agreement
      { agreementName = "adjacent half-open cycles do not overlap; overlapping ones refuse",
        agreementCommands =
          [ AddTrack 0 0,
            AddCycle 0 1 0 7,
            AddCycle 0 2 7 14,
            AddCycle 0 3 5 10
          ],
        expected =
          ( CycleOverlap 0 1 3,
            CanonicalState
              { canonicalGoals = [],
                canonicalBlocks = [],
                canonicalParents = [],
                canonicalTracks = [0],
                canonicalCycles =
                  [ CanonicalCycle 1 0 0 7,
                    CanonicalCycle 2 0 7 14
                  ],
                canonicalSchedule = [],
                canonicalDues = []
              }
          )
      }
  ]

agreement :: Agreement -> IO Reference -> TestTree
agreement a getReference = testCase (agreementName a) $ do
  reference <- getReference
  zone <- requireUtc
  let pool = mkPool [UUID.fromWords64 0 i | i <- [1 .. 6]]
      (coreOutcomes, coreFinal) = foldl step ([], Plan.emptyPlan) (agreementCommands a)
      step (outcomes, plan) command =
        let (outcome, plan', _) = runCore zone pool command plan in (outcomes <> [outcome], plan')
  resetReference reference
  specOutcomes <- mapM (runReference reference . toRefCommand) (agreementCommands a)
  specFinal <- referenceState reference
  (last coreOutcomes, canonical pool coreFinal) @?= expected a
  (last specOutcomes, specFinal) @?= expected a
