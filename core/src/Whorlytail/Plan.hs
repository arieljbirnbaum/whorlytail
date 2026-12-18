module Whorlytail.Plan
  ( TrackId,
    CycleId,
    CycleInterval (..),
    Plan (..),
    emptyPlan,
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
    tracks,
    cyclesOnTrack,
    scheduleOf,
    dueOf,
    addTrack,
    removeTrack,
    moveTrack,
    addCycle,
    removeCycle,
    setCycleInterval,
    moveCycle,
    setSchedule,
    unsetSchedule,
    setDue,
    unsetDue,
    withBacklog,
    withBacklogE,
    removeGoalFromPlan,
    intervalValid,
    intervalsOverlap,
  )
where

import Data.List (delete, find)
import Data.Map.Strict (Map)
import Data.Map.Strict qualified as Map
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

data CycleInterval = CycleInterval
  { startTime :: DateTime,
    endTime :: DateTime
  }
  deriving (Show)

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
    dueMap :: Map GoalId DateTime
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
      dueMap = Map.empty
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
  | otherwise = Right plan {trackOrder = delete trackId (trackOrder plan)}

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
      scheduleMap = Map.filter (/= cycleId) (scheduleMap plan)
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

-- | Apply a pure backlog change; drop schedule/due rows for missing goals.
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
          dueMap = Map.filterWithKey (\goalId _ -> Map.member goalId present) (dueMap plan)
        }
