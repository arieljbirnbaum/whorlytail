{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.PlanSpec (tests) where

import Data.Time (LocalTime (..), TimeOfDay (..), UTCTime, fromGregorian)
import Data.UUID.Types qualified as UUID
import Data.Word (Word64)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertFailure, testCase, (@?=))
import Whorlytail.Backlog
  ( GoalId,
    GoalNotFoundError (..),
    GoalPayload (..),
    Uid (..),
    setGoal,
  )
import Whorlytail.Plan
import Whorlytail.Time (DateTime (..), Zoned (..), resolve)
import Whorlytail.Time.Zone (ZoneName, parseZoneName)

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Plan"
    [ trackTests,
      cycleTests,
      scheduleTests,
      dueTests,
      reviewTests,
      backlogInteractionTests
    ]

tid :: Word64 -> TrackId
tid = Uid . UUID.fromWords64 1

cid :: Word64 -> CycleId
cid = Uid . UUID.fromWords64 2

gid :: Word64 -> GoalId
gid = Uid . UUID.fromWords64 0

berlin :: IO ZoneName
berlin = either (assertFailure . show) pure (parseZoneName "Europe/Berlin")

wall :: ZoneName -> Integer -> Int -> Int -> Int -> Int -> DateTime
wall zone year month day hour minute =
  Wall (LocalTime (fromGregorian year month day) (TimeOfDay hour minute 0)) zone

interval :: ZoneName -> (Integer, Int, Int) -> (Integer, Int, Int) -> CycleInterval
interval zone (y0, m0, d0) (y1, m1, d1) =
  CycleInterval
    { startTime = wall zone y0 m0 d0 0 0,
      endTime = wall zone y1 m1 d1 0 0
    }

resolvedStart :: CycleInterval -> UTCTime
resolvedStart = zonedInstant . resolve . startTime

expectRight :: (Show e) => Either e a -> IO a
expectRight (Right x) = pure x
expectRight (Left e) = assertFailure ("Expected Right, got Left: " <> show e)

expectLeft :: (Show a) => Either e a -> IO e
expectLeft (Left e) = pure e
expectLeft (Right x) = assertFailure ("Expected Left, got Right: " <> show x)

withTrack :: TrackId -> Plan -> IO Plan
withTrack trackId plan = expectRight (addTrack trackId 0 plan)

gdata :: GoalPayload
gdata = GoalPayload {title = "g", description = mempty}

planWithGoal :: Plan
planWithGoal =
  withBacklog (setGoal (gid 1) gdata) emptyPlan

trackTests :: TestTree
trackTests =
  testGroup
    "tracks"
    [ testCase "empty plan has no tracks" $
        tracks emptyPlan @?= [],
      testCase "addTrack inserts at index and refuses out of range" $ do
        p1 <- expectRight (addTrack (tid 1) 0 emptyPlan)
        tracks p1 @?= [tid 1]
        p2 <- expectRight (addTrack (tid 2) 0 p1)
        tracks p2 @?= [tid 2, tid 1]
        p3 <- expectRight (addTrack (tid 3) 2 p2)
        tracks p3 @?= [tid 2, tid 1, tid 3]
        err <- expectLeft (addTrack (tid 4) 4 p3)
        err @?= TrackIndexInvalid 4,
      testCase "addTrack refuses duplicate track id" $ do
        p1 <- expectRight (addTrack (tid 1) 0 emptyPlan)
        err <- expectLeft (addTrack (tid 1) 1 p1)
        err @?= TrackIndexInvalid 1,
      testCase "removeTrack is idempotent when missing and refuses when non-empty" $ do
        zone <- berlin
        p0 <- withTrack (tid 1) emptyPlan
        p1 <- expectRight (removeTrack (tid 99) p0)
        tracks p1 @?= [tid 1]
        p2 <-
          expectRight
            ( addCycle
                (tid 1)
                (cid 1)
                (interval zone (2026, 12, 1) (2026, 12, 8))
                p1
            )
        err <- expectLeft (removeTrack (tid 1) p2)
        err @?= TrackNotEmpty (tid 1)
        p3 <- expectRight (removeTrack (tid 1) (removeCycle (cid 1) p2))
        tracks p3 @?= [],
      testCase "moveTrack reorders and refuses missing / bad index" $ do
        p0 <- expectRight (addTrack (tid 1) 0 emptyPlan)
        p1 <- expectRight (addTrack (tid 2) 1 p0)
        p2 <- expectRight (addTrack (tid 3) 2 p1)
        p3 <- expectRight (moveTrack (tid 3) 0 p2)
        tracks p3 @?= [tid 3, tid 1, tid 2]
        missing <- expectLeft (moveTrack (tid 9) 0 p3)
        missing @?= Left (TrackNotFound (tid 9))
        badIndex <- expectLeft (moveTrack (tid 1) 3 p3)
        badIndex @?= Right (TrackIndexInvalid 3)
    ]

cycleTests :: TestTree
cycleTests =
  testGroup
    "cycles"
    [ testCase "addCycle places a cycle and refuses missing track / bad bounds / overlap" $ do
        zone <- berlin
        p0 <- withTrack (tid 1) emptyPlan
        let week1 = interval zone (2026, 12, 1) (2026, 12, 8)
            week2 = interval zone (2026, 12, 8) (2026, 12, 15)
            bad = interval zone (2026, 12, 8) (2026, 12, 1)
            overlap = interval zone (2026, 12, 5) (2026, 12, 12)
        missingTrack <- expectLeft (addCycle (tid 9) (cid 1) week1 emptyPlan)
        case missingTrack of
          Left (TrackNotFound t) -> t @?= tid 9
          other -> assertFailure ("expected TrackNotFound, got " <> show other)
        badBounds <- expectLeft (addCycle (tid 1) (cid 1) bad p0)
        case badBounds of
          Right (Left (CycleIntervalInvalid _)) -> pure ()
          other -> assertFailure ("expected CycleIntervalInvalid, got " <> show other)
        p1 <- expectRight (addCycle (tid 1) (cid 1) week1 p0)
        fmap fst (cyclesOnTrack p1 (tid 1)) @?= [cid 1]
        p2 <- expectRight (addCycle (tid 1) (cid 2) week2 p1)
        length (cyclesOnTrack p2 (tid 1)) @?= 2
        overlapped <- expectLeft (addCycle (tid 1) (cid 3) overlap p2)
        case overlapped of
          Right (Right (Right CycleOverlap {})) -> pure ()
          other -> assertFailure ("expected CycleOverlap, got " <> show other),
      testCase "cycleOverlap names the earliest-inserted overlapping cycle" $ do
        zone <- berlin
        p0 <- withTrack (tid 1) emptyPlan
        -- Insert higher id first so Map key order would prefer the later cycle.
        let firstInterval = interval zone (2026, 12, 8) (2026, 12, 15)
            secondInterval = interval zone (2026, 12, 1) (2026, 12, 8)
            spanning = interval zone (2026, 12, 1) (2026, 12, 15)
        p1 <- expectRight (addCycle (tid 1) (cid 2) firstInterval p0)
        p2 <- expectRight (addCycle (tid 1) (cid 1) secondInterval p1)
        fmap fst (cyclesOnTrack p2 (tid 1)) @?= [cid 2, cid 1]
        overlapped <- expectLeft (addCycle (tid 1) (cid 3) spanning p2)
        case overlapped of
          Right
            ( Right
                ( Right
                    ( CycleOverlap
                        track
                        (existing, _)
                        (attempted, _)
                      )
                  )
              ) -> do
              track @?= tid 1
              existing @?= cid 2
              attempted @?= cid 3
          other -> assertFailure ("expected CycleOverlap on cid 2, got " <> show other),
      testCase "removeCycle drops the cycle from insertion order for later overlaps" $ do
        zone <- berlin
        p0 <- withTrack (tid 1) emptyPlan
        let firstInterval = interval zone (2026, 12, 1) (2026, 12, 8)
            secondInterval = interval zone (2026, 12, 8) (2026, 12, 15)
            spanning = interval zone (2026, 12, 1) (2026, 12, 15)
        p1 <- expectRight (addCycle (tid 1) (cid 1) firstInterval p0)
        p2 <- expectRight (addCycle (tid 1) (cid 2) secondInterval p1)
        let p3 = removeCycle (cid 1) p2
        overlapped <- expectLeft (addCycle (tid 1) (cid 3) spanning p3)
        case overlapped of
          Right (Right (Right (CycleOverlap _ (existing, _) _))) -> existing @?= cid 2
          other -> assertFailure ("expected CycleOverlap on cid 2, got " <> show other),
      testCase "moveCycle appends so overlap witnesses follow destination-track order" $ do
        zone <- berlin
        p0 <- expectRight (addTrack (tid 1) 0 emptyPlan)
        p1 <- expectRight (addTrack (tid 2) 1 p0)
        let onTrack2 = interval zone (2026, 12, 1) (2026, 12, 8)
            onTrack1 = interval zone (2026, 12, 8) (2026, 12, 15)
            spanning = interval zone (2026, 12, 1) (2026, 12, 15)
        p2 <- expectRight (addCycle (tid 2) (cid 1) onTrack2 p1)
        p3 <- expectRight (addCycle (tid 1) (cid 2) onTrack1 p2)
        moved <- expectRight (moveCycle (cid 1) (tid 1) p3)
        fmap fst (cyclesOnTrack moved (tid 1)) @?= [cid 2, cid 1]
        overlapped <- expectLeft (addCycle (tid 1) (cid 3) spanning moved)
        case overlapped of
          Right (Right (Right (CycleOverlap _ (existing, _) _))) -> existing @?= cid 2
          other -> assertFailure ("expected CycleOverlap on cid 2, got " <> show other),
      testCase "addCycle refuses a reused cycle id" $ do
        zone <- berlin
        p0 <- withTrack (tid 1) emptyPlan
        p1 <-
          expectRight
            ( addCycle
                (tid 1)
                (cid 1)
                (interval zone (2026, 12, 1) (2026, 12, 8))
                p0
            )
        err <-
          expectLeft
            ( addCycle
                (tid 1)
                (cid 1)
                (interval zone (2026, 12, 8) (2026, 12, 15))
                p1
            )
        case err of
          Right (Right (Left (CycleAlreadyExists c))) -> c @?= cid 1
          other -> assertFailure ("expected CycleAlreadyExists, got " <> show other),
      testCase "removeCycle clears schedules that pointed at it" $ do
        zone <- berlin
        let p0 = planWithGoal
        p1 <- withTrack (tid 1) p0
        p2 <-
          expectRight
            ( addCycle
                (tid 1)
                (cid 1)
                (interval zone (2026, 12, 1) (2026, 12, 8))
                p1
            )
        p3 <- expectRight (setSchedule (gid 1) (cid 1) p2)
        scheduleOf p3 (gid 1) @?= Just (cid 1)
        let p4 = removeCycle (cid 1) p3
        scheduleOf p4 (gid 1) @?= Nothing
        fmap fst (cyclesOnTrack p4 (tid 1)) @?= []
        let p5 = removeCycle (cid 1) p4
        fmap fst (cyclesOnTrack p5 (tid 1)) @?= [],
      testCase "setCycleInterval updates bounds and refuses overlap" $ do
        zone <- berlin
        p0 <- withTrack (tid 1) emptyPlan
        p1 <-
          expectRight
            ( addCycle
                (tid 1)
                (cid 1)
                (interval zone (2026, 12, 1) (2026, 12, 8))
                p0
            )
        p2 <-
          expectRight
            ( addCycle
                (tid 1)
                (cid 2)
                (interval zone (2026, 12, 8) (2026, 12, 15))
                p1
            )
        let shortened = interval zone (2026, 12, 1) (2026, 12, 7)
        p3 <- expectRight (setCycleInterval (cid 1) shortened p2)
        case lookup (cid 1) (cyclesOnTrack p3 (tid 1)) of
          Just i -> resolvedStart i @?= resolvedStart shortened
          Nothing -> assertFailure "cycle 1 missing"
        overlapped <-
          expectLeft
            ( setCycleInterval
                (cid 1)
                (interval zone (2026, 12, 1) (2026, 12, 10))
                p3
            )
        case overlapped of
          Right (Right (CycleOverlap _ (existing, _) _)) -> existing @?= cid 2
          other -> assertFailure ("expected CycleOverlap on cid 2, got " <> show other),
      testCase "moveCycle keeps id and refuses destination overlap" $ do
        zone <- berlin
        p0 <- expectRight (addTrack (tid 1) 0 emptyPlan)
        p1 <- expectRight (addTrack (tid 2) 1 p0)
        let week = interval zone (2026, 12, 1) (2026, 12, 8)
        p2 <- expectRight (addCycle (tid 1) (cid 1) week p1)
        p3 <- expectRight (addCycle (tid 2) (cid 2) week p2)
        moved <- expectRight (moveCycle (cid 1) (tid 2) p2)
        fmap fst (cyclesOnTrack moved (tid 1)) @?= []
        fmap fst (cyclesOnTrack moved (tid 2)) @?= [cid 1]
        let withGoal = withBacklog (setGoal (gid 1) gdata) moved
        scheduled <- expectRight (setSchedule (gid 1) (cid 1) withGoal)
        scheduleOf scheduled (gid 1) @?= Just (cid 1)
        blocked <- expectLeft (moveCycle (cid 1) (tid 2) p3)
        case blocked of
          Right (Right CycleOverlap {}) -> pure ()
          other -> assertFailure ("expected CycleOverlap, got " <> show other)
    ]

scheduleTests :: TestTree
scheduleTests =
  testGroup
    "schedule"
    [ testCase "setSchedule requires goal and cycle; unset is idempotent" $ do
        zone <- berlin
        p0 <- withTrack (tid 1) planWithGoal
        p1 <-
          expectRight
            ( addCycle
                (tid 1)
                (cid 1)
                (interval zone (2026, 12, 1) (2026, 12, 8))
                p0
            )
        missingGoal <- expectLeft (setSchedule (gid 9) (cid 1) p1)
        missingGoal @?= Left (GoalNotFound (gid 9))
        missingCycle <- expectLeft (setSchedule (gid 1) (cid 9) p1)
        missingCycle @?= Right (CycleNotFound (cid 9))
        p2 <- expectRight (setSchedule (gid 1) (cid 1) p1)
        scheduleOf p2 (gid 1) @?= Just (cid 1)
        let p3 = unsetSchedule (gid 1) p2
        scheduleOf p3 (gid 1) @?= Nothing
        scheduleOf (unsetSchedule (gid 1) p3) (gid 1) @?= Nothing
    ]

dueTests :: TestTree
dueTests =
  testGroup
    "dues"
    [ testCase "setDue requires the goal; unset is idempotent" $ do
        zone <- berlin
        let due = wall zone 2026 12 12 17 0
        missing <- expectLeft (setDue (gid 9) due emptyPlan)
        missing @?= GoalNotFound (gid 9)
        p1 <- expectRight (setDue (gid 1) due planWithGoal)
        case dueOf p1 (gid 1) of
          Just d -> zonedInstant (resolve d) @?= zonedInstant (resolve due)
          Nothing -> assertFailure "due missing"
        let p2 = unsetDue (gid 1) p1
        case dueOf p2 (gid 1) of
          Nothing -> pure ()
          Just _ -> assertFailure "due should be cleared"
        case dueOf (unsetDue (gid 1) p2) (gid 1) of
          Nothing -> pure ()
          Just _ -> assertFailure "due should stay cleared"
    ]

reviewTests :: TestTree
reviewTests =
  testGroup
    "review notes"
    [ testCase "cycle outcome, remarks, and finish require the cycle" $ do
        zone <- berlin
        p0 <- withTrack (tid 1) emptyPlan
        p1 <-
          expectRight
            ( addCycle
                (tid 1)
                (cid 1)
                (interval zone (2026, 12, 1) (2026, 12, 8))
                p0
            )
        missing <- expectLeft (setCycleOutcome (cid 9) "x" p1)
        missing @?= CycleNotFound (cid 9)
        p2 <- expectRight (setCycleOutcome (cid 1) "Shipped" p1)
        cycleOutcome (cycleReviewOf p2 (cid 1)) @?= "Shipped"
        p3 <-
          expectRight
            ( appendCycleRemark
                (cid 1)
                CycleRemark {remarkAtMs = 10, remarkText = "hot"}
                p2
            )
        cycleRemarks (cycleReviewOf p3 (cid 1))
          @?= [CycleRemark {remarkAtMs = 10, remarkText = "hot"}]
        let p4 =
              removeCycleRemark
                (cid 1)
                CycleRemark {remarkAtMs = 10, remarkText = "hot"}
                p3
        cycleRemarks (cycleReviewOf p4 (cid 1)) @?= []
        pLater <-
          expectRight
            ( appendCycleRemark
                (cid 1)
                CycleRemark {remarkAtMs = 20, remarkText = "later"}
                p3
            )
        let pKeep =
              removeCycleRemark
                (cid 1)
                CycleRemark {remarkAtMs = 10, remarkText = "hot"}
                pLater
        cycleRemarks (cycleReviewOf pKeep (cid 1))
          @?= [CycleRemark {remarkAtMs = 20, remarkText = "later"}]
        p5 <- expectRight (finishCycle (cid 1) p2)
        cycleFinished (cycleReviewOf p5 (cid 1)) @?= True
        let p6 = unfinishCycle (cid 1) p5
        cycleFinished (cycleReviewOf p6 (cid 1)) @?= False,
      testCase "goal outcome requires the goal and empty text drops the row" $ do
        missing <- expectLeft (setGoalOutcome (gid 9) "x" emptyPlan)
        missing @?= GoalNotFound (gid 9)
        p1 <- expectRight (setGoalOutcome (gid 1) "Done well" planWithGoal)
        goalOutcomeOf p1 (gid 1) @?= "Done well"
        p2 <- expectRight (setGoalOutcome (gid 1) "" p1)
        goalOutcomeOf p2 (gid 1) @?= "",
      testCase "removeCycle and removeGoal clear Review rows" $ do
        zone <- berlin
        p0 <- withTrack (tid 1) planWithGoal
        p1 <-
          expectRight
            ( addCycle
                (tid 1)
                (cid 1)
                (interval zone (2026, 12, 1) (2026, 12, 8))
                p0
            )
        p2 <- expectRight (setCycleOutcome (cid 1) "note" p1)
        p3 <- expectRight (setGoalOutcome (gid 1) "goal note" p2)
        let p4 = removeCycle (cid 1) p3
        cycleReviewOf p4 (cid 1) @?= emptyCycleReview
        let p5 = removeGoalFromPlan (gid 1) p3
        goalOutcomeOf p5 (gid 1) @?= ""
    ]

backlogInteractionTests :: TestTree
backlogInteractionTests =
  testGroup
    "backlog interaction"
    [ testCase "removeGoalFromPlan clears schedule and due" $ do
        zone <- berlin
        p0 <- withTrack (tid 1) planWithGoal
        p1 <-
          expectRight
            ( addCycle
                (tid 1)
                (cid 1)
                (interval zone (2026, 12, 1) (2026, 12, 8))
                p0
            )
        p2 <- expectRight (setSchedule (gid 1) (cid 1) p1)
        p3 <- expectRight (setDue (gid 1) (wall zone 2026 12 12 17 0) p2)
        let p4 = removeGoalFromPlan (gid 1) p3
        scheduleOf p4 (gid 1) @?= Nothing
        case dueOf p4 (gid 1) of
          Nothing -> pure ()
          Just _ -> assertFailure "due should clear with the goal"
    ]
