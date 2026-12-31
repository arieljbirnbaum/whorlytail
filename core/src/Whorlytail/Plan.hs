{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Plan
  ( TrackId,
    CycleId,
    TrackScale (..),
    renderTrackScale,
    CycleInterval (..),
    CycleRemark (..),
    CycleReview (..),
    Plan (..),
    emptyPlan,
    emptyCycleReview,
    TrackNotFoundError (..),
    CycleNotFoundError (..),
    CycleIntervalInvalidError (..),
    CycleOverlapError (..),
    CycleAlreadyExistsError (..),
    TrackIndexInvalidError (..),
    TrackNotEmptyError (..),
    AddTrackError,
    RemoveTrackError,
    MoveTrackError,
    AddCycleError,
    SetCycleIntervalError,
    MoveCycleError,
    SetScheduleError,
    SetDueError,
    SetCycleOutcomeError,
    SetGoalOutcomeError,
    AppendCycleRemarkError,
    FinishCycleError,
    tracks,
    cyclesOnTrack,
    scheduleOf,
    dueOf,
    cycleReviewOf,
    goalOutcomeOf,
    addTrack,
    removeTrack,
    moveTrack,
    setTrackScale,
    unsetTrackScale,
    trackScaleOf,
    addCycle,
    removeCycle,
    setCycleInterval,
    moveCycle,
    setSchedule,
    unsetSchedule,
    setDue,
    unsetDue,
    setCycleOutcome,
    setGoalOutcome,
    appendCycleRemark,
    removeCycleRemark,
    finishCycle,
    unfinishCycle,
    withBacklog,
    withBacklogE,
    removeGoalFromPlan,
    intervalValid,
    intervalsOverlap,
  )
where

import Data.Int (Int64)
import Data.List (delete, find)
import Data.Map.Strict (Map)
import Data.Map.Strict qualified as Map
import Data.Text (Text)
import Data.Time (UTCTime)
import Whorlytail.Backlog
  ( Backlog,
    GoalId,
    GoalNotFoundError (..),
    Uid,
    emptyBacklog,
    goals,
    removeGoal,
  )
import Whorlytail.Time (DateTime, Zoned (..), resolve)

data Track

data Cycle

type TrackId = Uid Track

type CycleId = Uid Cycle

data TrackScale = DayScale | WeekScale | MonthScale | QuarterScale | YearScale
  deriving (Eq, Show, Enum, Bounded)

renderTrackScale :: TrackScale -> Text
renderTrackScale scale = case scale of
  DayScale -> "day"
  WeekScale -> "week"
  MonthScale -> "month"
  QuarterScale -> "quarter"
  YearScale -> "year"

data CycleInterval = CycleInterval
  { startTime :: DateTime,
    endTime :: DateTime
  }
  deriving (Show)

data CycleRemark = CycleRemark
  { remarkAtMs :: Int64,
    remarkText :: Text
  }
  deriving (Eq, Show)

data CycleReview = CycleReview
  { cycleOutcome :: Text,
    cycleRemarks :: [CycleRemark],
    cycleFinished :: Bool
  }
  deriving (Eq, Show)

emptyCycleReview :: CycleReview
emptyCycleReview =
  CycleReview
    { cycleOutcome = "",
      cycleRemarks = [],
      cycleFinished = False
    }

data Plan = Plan
  { planBacklog :: Backlog,
    -- | Display order of tracks (scale hierarchy).
    trackOrder :: [TrackId],
    -- | Plan-scoped cycle id → (current track, interval).
    cycleMap :: Map CycleId (TrackId, CycleInterval),
    -- | Insertion order of cycle ids (overlap witnesses walk this).
    cycleOrder :: [CycleId],
    -- | Goal → at most one cycle that exists.
    scheduleMap :: Map GoalId CycleId,
    -- | Goal → due point.
    dueMap :: Map GoalId DateTime,
    cycleReviewMap :: Map CycleId CycleReview,
    goalOutcomeMap :: Map GoalId Text,
    trackScaleMap :: Map TrackId TrackScale
  }
  deriving (Show)

emptyPlan :: Plan
emptyPlan =
  Plan
    { planBacklog = emptyBacklog,
      trackOrder = [],
      cycleMap = Map.empty,
      cycleOrder = [],
      scheduleMap = Map.empty,
      dueMap = Map.empty,
      cycleReviewMap = Map.empty,
      goalOutcomeMap = Map.empty,
      trackScaleMap = Map.empty
    }

newtype TrackNotFoundError = TrackNotFound TrackId
  deriving (Eq, Show)

newtype CycleNotFoundError = CycleNotFound CycleId
  deriving (Eq, Show)

newtype CycleIntervalInvalidError = CycleIntervalInvalid CycleInterval
  deriving (Show)

data CycleOverlapError = CycleOverlap
  { overlapTrack :: TrackId,
    overlapExisting :: (CycleId, CycleInterval),
    overlapAttempted :: (CycleId, CycleInterval)
  }
  deriving (Show)

newtype TrackIndexInvalidError = TrackIndexInvalid Int
  deriving (Eq, Show)

newtype TrackNotEmptyError = TrackNotEmpty TrackId
  deriving (Eq, Show)

type AddTrackError = TrackIndexInvalidError

type RemoveTrackError = TrackNotEmptyError

type MoveTrackError = Either TrackNotFoundError TrackIndexInvalidError

type AddCycleError =
  Either
    TrackNotFoundError
    (Either CycleIntervalInvalidError (Either CycleAlreadyExistsError CycleOverlapError))

-- | Fresh cycle ids only; refuse if the id is already in the plan.
newtype CycleAlreadyExistsError = CycleAlreadyExists CycleId
  deriving (Eq, Show)

type SetCycleIntervalError =
  Either CycleNotFoundError (Either CycleIntervalInvalidError CycleOverlapError)

type MoveCycleError =
  Either CycleNotFoundError (Either TrackNotFoundError CycleOverlapError)

type SetScheduleError = Either GoalNotFoundError CycleNotFoundError

type SetDueError = GoalNotFoundError

type SetCycleOutcomeError = CycleNotFoundError

type SetGoalOutcomeError = GoalNotFoundError

type AppendCycleRemarkError = CycleNotFoundError

type FinishCycleError = CycleNotFoundError

-- | Tracks in display order.
tracks :: Plan -> [TrackId]
tracks = trackOrder

-- | Cycles on a track, in plan insertion order (same order the Lean reference uses).
cyclesOnTrack :: Plan -> TrackId -> [(CycleId, CycleInterval)]
cyclesOnTrack plan trackId =
  [ (cycleId, interval)
  | cycleId <- cycleOrder plan,
    Just (track, interval) <- [Map.lookup cycleId (cycleMap plan)],
    track == trackId
  ]

scheduleOf :: Plan -> GoalId -> Maybe CycleId
scheduleOf plan goalId = Map.lookup goalId (scheduleMap plan)

dueOf :: Plan -> GoalId -> Maybe DateTime
dueOf plan goalId = Map.lookup goalId (dueMap plan)

cycleReviewOf :: Plan -> CycleId -> CycleReview
cycleReviewOf plan cycleId =
  Map.findWithDefault emptyCycleReview cycleId (cycleReviewMap plan)

goalOutcomeOf :: Plan -> GoalId -> Text
goalOutcomeOf plan goalId =
  Map.findWithDefault "" goalId (goalOutcomeMap plan)

resolvedInstant :: DateTime -> UTCTime
resolvedInstant = zonedInstant . resolve

-- | Half-open membership on resolved instants: start ≤ t < end.
containsInstant :: CycleInterval -> UTCTime -> Bool
containsInstant interval time =
  let start = resolvedInstant (startTime interval)
      end = resolvedInstant (endTime interval)
   in start <= time && time < end

intervalValid :: CycleInterval -> Bool
intervalValid interval =
  resolvedInstant (startTime interval) < resolvedInstant (endTime interval)

-- | Spec overlap: other.start ∈ this ∨ this.start ∈ other.
intervalsOverlap :: CycleInterval -> CycleInterval -> Bool
intervalsOverlap a b =
  containsInstant a (resolvedInstant (startTime b))
    || containsInstant b (resolvedInstant (startTime a))

insertAt :: Int -> a -> [a] -> Maybe [a]
insertAt index item xs
  | index < 0 || index > length xs = Nothing
  | otherwise = Just (before ++ item : after)
  where
    (before, after) = splitAt index xs

moveToIndex :: (Eq a) => a -> Int -> [a] -> Maybe [a]
moveToIndex item index xs
  | item `notElem` xs = Nothing
  | index < 0 || index > length without = Nothing
  | otherwise = Just (before ++ item : after)
  where
    without = delete item xs
    (before, after) = splitAt index without

addTrack :: TrackId -> Int -> Plan -> Either AddTrackError Plan
addTrack trackId index plan
  | trackId `elem` trackOrder plan = Left (TrackIndexInvalid index)
  | otherwise =
      case insertAt index trackId (trackOrder plan) of
        Nothing -> Left (TrackIndexInvalid index)
        Just order -> Right plan {trackOrder = order}

removeTrack :: TrackId -> Plan -> Either RemoveTrackError Plan
removeTrack trackId plan
  | trackId `notElem` trackOrder plan = Right plan
  | any ((== trackId) . fst) (Map.elems (cycleMap plan)) = Left (TrackNotEmpty trackId)
  | otherwise =
      Right
        plan
          { trackOrder = delete trackId (trackOrder plan),
            trackScaleMap = Map.delete trackId (trackScaleMap plan)
          }

trackScaleOf :: Plan -> TrackId -> Maybe TrackScale
trackScaleOf plan trackId = Map.lookup trackId (trackScaleMap plan)

setTrackScale :: TrackId -> TrackScale -> Plan -> Either TrackNotFoundError Plan
setTrackScale trackId scale plan
  | trackId `notElem` trackOrder plan = Left (TrackNotFound trackId)
  | otherwise = Right plan {trackScaleMap = Map.insert trackId scale (trackScaleMap plan)}

unsetTrackScale :: TrackId -> Plan -> Plan
unsetTrackScale trackId plan = plan {trackScaleMap = Map.delete trackId (trackScaleMap plan)}

moveTrack :: TrackId -> Int -> Plan -> Either MoveTrackError Plan
moveTrack trackId index plan
  | trackId `notElem` trackOrder plan = Left (Left (TrackNotFound trackId))
  | otherwise =
      case moveToIndex trackId index (trackOrder plan) of
        Nothing -> Left (Right (TrackIndexInvalid index))
        Just order -> Right plan {trackOrder = order}

overlappingOnTrack ::
  Plan ->
  TrackId ->
  CycleId ->
  CycleInterval ->
  Maybe (CycleId, CycleInterval)
overlappingOnTrack plan trackId selfId interval =
  find
    (\(otherId, otherInterval) -> otherId /= selfId && intervalsOverlap interval otherInterval)
    (cyclesOnTrack plan trackId)

addCycle ::
  TrackId ->
  CycleId ->
  CycleInterval ->
  Plan ->
  Either AddCycleError Plan
addCycle trackId cycleId interval plan
  | trackId `notElem` trackOrder plan =
      Left (Left (TrackNotFound trackId))
  | not (intervalValid interval) =
      Left (Right (Left (CycleIntervalInvalid interval)))
  | Map.member cycleId (cycleMap plan) =
      Left (Right (Right (Left (CycleAlreadyExists cycleId))))
  | otherwise =
      case overlappingOnTrack plan trackId cycleId interval of
        Just existing ->
          Left (Right (Right (Right (CycleOverlap trackId existing (cycleId, interval)))))
        Nothing ->
          Right
            plan
              { cycleMap = Map.insert cycleId (trackId, interval) (cycleMap plan),
                cycleOrder = cycleOrder plan ++ [cycleId]
              }

removeCycle :: CycleId -> Plan -> Plan
removeCycle cycleId plan =
  plan
    { cycleMap = Map.delete cycleId (cycleMap plan),
      cycleOrder = delete cycleId (cycleOrder plan),
      scheduleMap = Map.filter (/= cycleId) (scheduleMap plan),
      cycleReviewMap = Map.delete cycleId (cycleReviewMap plan)
    }

setCycleInterval ::
  CycleId ->
  CycleInterval ->
  Plan ->
  Either SetCycleIntervalError Plan
setCycleInterval cycleId interval plan =
  case Map.lookup cycleId (cycleMap plan) of
    Nothing -> Left (Left (CycleNotFound cycleId))
    Just (trackId, _)
      | not (intervalValid interval) ->
          Left (Right (Left (CycleIntervalInvalid interval)))
      | otherwise ->
          case overlappingOnTrack plan trackId cycleId interval of
            Just existing ->
              Left (Right (Right (CycleOverlap trackId existing (cycleId, interval))))
            Nothing ->
              Right
                plan
                  { cycleMap = Map.insert cycleId (trackId, interval) (cycleMap plan)
                  }

moveCycle :: CycleId -> TrackId -> Plan -> Either MoveCycleError Plan
moveCycle cycleId trackId plan =
  case Map.lookup cycleId (cycleMap plan) of
    Nothing -> Left (Left (CycleNotFound cycleId))
    Just (oldTrack, interval)
      | trackId `notElem` trackOrder plan ->
          Left (Right (Left (TrackNotFound trackId)))
      | oldTrack == trackId ->
          Right plan
      | otherwise ->
          case overlappingOnTrack plan trackId cycleId interval of
            Just existing ->
              Left (Right (Right (CycleOverlap trackId existing (cycleId, interval))))
            Nothing ->
              -- Append so plan-wide order stays recoverable from per-track snapshot lists.
              Right
                plan
                  { cycleMap = Map.insert cycleId (trackId, interval) (cycleMap plan),
                    cycleOrder = delete cycleId (cycleOrder plan) ++ [cycleId]
                  }

setSchedule :: GoalId -> CycleId -> Plan -> Either SetScheduleError Plan
setSchedule goalId cycleId plan
  | Map.notMember goalId (goals (planBacklog plan)) =
      Left (Left (GoalNotFound goalId))
  | Map.notMember cycleId (cycleMap plan) =
      Left (Right (CycleNotFound cycleId))
  | otherwise =
      Right plan {scheduleMap = Map.insert goalId cycleId (scheduleMap plan)}

unsetSchedule :: GoalId -> Plan -> Plan
unsetSchedule goalId plan =
  plan {scheduleMap = Map.delete goalId (scheduleMap plan)}

setDue :: GoalId -> DateTime -> Plan -> Either SetDueError Plan
setDue goalId due plan
  | Map.notMember goalId (goals (planBacklog plan)) =
      Left (GoalNotFound goalId)
  | otherwise =
      Right plan {dueMap = Map.insert goalId due (dueMap plan)}

unsetDue :: GoalId -> Plan -> Plan
unsetDue goalId plan =
  plan {dueMap = Map.delete goalId (dueMap plan)}

setCycleOutcome :: CycleId -> Text -> Plan -> Either SetCycleOutcomeError Plan
setCycleOutcome cycleId outcome plan
  | Map.notMember cycleId (cycleMap plan) =
      Left (CycleNotFound cycleId)
  | otherwise =
      Right plan {cycleReviewMap = storeCycleReview cycleId review' (cycleReviewMap plan)}
  where
    review = cycleReviewOf plan cycleId
    review' = review {cycleOutcome = outcome}

setGoalOutcome :: GoalId -> Text -> Plan -> Either SetGoalOutcomeError Plan
setGoalOutcome goalId outcome plan
  | Map.notMember goalId (goals (planBacklog plan)) =
      Left (GoalNotFound goalId)
  | otherwise =
      Right plan {goalOutcomeMap = storeGoalOutcome goalId outcome (goalOutcomeMap plan)}

appendCycleRemark ::
  CycleId ->
  CycleRemark ->
  Plan ->
  Either AppendCycleRemarkError Plan
appendCycleRemark cycleId remark plan
  | Map.notMember cycleId (cycleMap plan) =
      Left (CycleNotFound cycleId)
  | otherwise =
      Right plan {cycleReviewMap = storeCycleReview cycleId review' (cycleReviewMap plan)}
  where
    review = cycleReviewOf plan cycleId
    review' = review {cycleRemarks = cycleRemarks review ++ [remark]}

removeCycleRemark :: CycleId -> CycleRemark -> Plan -> Plan
removeCycleRemark cycleId remark plan =
  case Map.lookup cycleId (cycleMap plan) of
    Nothing -> plan
    Just _ ->
      plan {cycleReviewMap = storeCycleReview cycleId review' (cycleReviewMap plan)}
  where
    review = cycleReviewOf plan cycleId
    review' = review {cycleRemarks = dropLastMatching remark (cycleRemarks review)}

dropLastMatching :: (Eq a) => a -> [a] -> [a]
dropLastMatching target items =
  reverse (dropFirstMatching target (reverse items))

dropFirstMatching :: (Eq a) => a -> [a] -> [a]
dropFirstMatching _ [] = []
dropFirstMatching target (item : rest)
  | item == target = rest
  | otherwise = item : dropFirstMatching target rest

finishCycle :: CycleId -> Plan -> Either FinishCycleError Plan
finishCycle cycleId plan
  | Map.notMember cycleId (cycleMap plan) =
      Left (CycleNotFound cycleId)
  | otherwise =
      Right plan {cycleReviewMap = storeCycleReview cycleId review' (cycleReviewMap plan)}
  where
    review = cycleReviewOf plan cycleId
    review' = review {cycleFinished = True}

unfinishCycle :: CycleId -> Plan -> Plan
unfinishCycle cycleId plan =
  case Map.lookup cycleId (cycleMap plan) of
    Nothing -> plan
    Just _ ->
      plan {cycleReviewMap = storeCycleReview cycleId review' (cycleReviewMap plan)}
  where
    review = cycleReviewOf plan cycleId
    review' = review {cycleFinished = False}

storeCycleReview ::
  CycleId ->
  CycleReview ->
  Map CycleId CycleReview ->
  Map CycleId CycleReview
storeCycleReview cycleId review reviews
  | review == emptyCycleReview = Map.delete cycleId reviews
  | otherwise = Map.insert cycleId review reviews

storeGoalOutcome :: GoalId -> Text -> Map GoalId Text -> Map GoalId Text
storeGoalOutcome goalId outcome outcomes
  | outcome == "" = Map.delete goalId outcomes
  | otherwise = Map.insert goalId outcome outcomes

-- | Apply a pure backlog change; drop schedule/due/outcome rows for missing goals.
withBacklog :: (Backlog -> Backlog) -> Plan -> Plan
withBacklog change plan =
  retainGoalMaps plan {planBacklog = change (planBacklog plan)}

withBacklogE :: (Backlog -> Either e Backlog) -> Plan -> Either e Plan
withBacklogE change plan = do
  backlog <- change (planBacklog plan)
  pure (retainGoalMaps plan {planBacklog = backlog})

removeGoalFromPlan :: GoalId -> Plan -> Plan
removeGoalFromPlan goalId = withBacklog (removeGoal goalId)

retainGoalMaps :: Plan -> Plan
retainGoalMaps plan =
  let present = goals (planBacklog plan)
   in plan
        { scheduleMap = Map.filterWithKey (\goalId _ -> Map.member goalId present) (scheduleMap plan),
          dueMap = Map.filterWithKey (\goalId _ -> Map.member goalId present) (dueMap plan),
          goalOutcomeMap = Map.filterWithKey (\goalId _ -> Map.member goalId present) (goalOutcomeMap plan)
        }
