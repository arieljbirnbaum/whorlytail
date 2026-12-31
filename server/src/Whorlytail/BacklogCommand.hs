{-# LANGUAGE GADTs #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.BacklogCommand
  ( BacklogCommand (..),
    SomeBacklogCommand (..),
    EdgeRejection,
    BatchRejection (..),
    CommandFailure (..),
    PlanCommandRefusal (..),
    applyBacklogCommand,
    encodeBacklogCommand,
    parseBacklogCommand,
    parseLoggedBacklogCommand,
  )
where

import Autodocodec (toJSONViaCodec)
import Control.Monad.Trans.Class (lift)
import Control.Monad.Trans.Except (except)
import Data.Aeson (Object, Value (Object))
import Data.Aeson.Key (Key)
import Data.Text (Text)
import Whorlytail.Backlog
import Whorlytail.Json
import Whorlytail.Plan
  ( CycleAlreadyExistsError (..),
    CycleId,
    CycleInterval (..),
    CycleIntervalInvalidError (..),
    CycleNotFoundError (..),
    CycleOverlapError (..),
    CycleRemark (..),
    Plan,
    TrackId,
    TrackIndexInvalidError (..),
    TrackNotEmptyError (..),
    TrackNotFoundError (..),
    addCycle,
    addTrack,
    appendCycleRemark,
    finishCycle,
    moveCycle,
    moveTrack,
    TrackScale,
    setTrackScale,
    unsetTrackScale,
    removeCycleRemark,
    removeCycle,
    removeTrack,
    setCycleInterval,
    setCycleOutcome,
    setDue,
    setGoalOutcome,
    setSchedule,
    unfinishCycle,
    unsetDue,
    unsetSchedule,
    withBacklog,
    withBacklogE,
  )
import Whorlytail.Time.Zone (UnknownZone (..))
import Whorlytail.Wire.Backlog
  ( WireDependencyEdge (..),
    WireParentEdge (..),
  )
import Whorlytail.Wire.Command
  ( WireBacklogCommand (..),
    parseWireBacklogCommand,
    parseWireBacklogCommandFromLog,
  )
import Whorlytail.Wire.Plan
  ( WireCycleRemark (..),
    WireInterval (..),
    WirePlacement (..),
    WireTrackScale (..),
  )
import Whorlytail.Wire.Time
  ( WireDateTime,
    resolveWireDateTime,
  )

type EdgeRejection = Either GoalNotFoundError DependencyCycleError

data PlanCommandRefusal
  = RefusedGoalNotFound GoalNotFoundError
  | RefusedTrackNotFound TrackNotFoundError
  | RefusedCycleNotFound CycleNotFoundError
  | RefusedCycleIntervalInvalid CycleIntervalInvalidError
  | RefusedCycleOverlap CycleOverlapError
  | RefusedCycleAlreadyExists CycleAlreadyExistsError
  | RefusedTrackIndexInvalid TrackIndexInvalidError
  | RefusedTrackNotEmpty TrackNotEmptyError
  | RefusedTimeZoneInvalid UnknownZone
  deriving (Show)

data BacklogCommand r where
  SetGoal :: GoalId -> GoalPayload -> BacklogCommand ()
  RemoveGoal :: GoalId -> BacklogCommand ()
  AddDependencyEdge :: DependencyEdge -> BacklogCommand (Either EdgeRejection ())
  RemoveDependencyEdge :: DependencyEdge -> BacklogCommand ()
  SetParent :: DependencyEdge -> BacklogCommand (Either SetParentError ())
  UnsetParent :: GoalId -> BacklogCommand ()
  SetState :: GoalStatus -> GoalId -> BacklogCommand (Either SetStateError ())
  AddTrack :: TrackId -> Int -> BacklogCommand (Either PlanCommandRefusal ())
  RemoveTrack :: TrackId -> BacklogCommand (Either PlanCommandRefusal ())
  MoveTrack :: TrackId -> Int -> BacklogCommand (Either PlanCommandRefusal ())
  SetTrackScale :: TrackId -> TrackScale -> BacklogCommand (Either PlanCommandRefusal ())
  UnsetTrackScale :: TrackId -> BacklogCommand ()
  AddCycle :: TrackId -> CycleId -> WireInterval -> BacklogCommand (Either PlanCommandRefusal ())
  RemoveCycle :: CycleId -> BacklogCommand ()
  SetCycleInterval :: CycleId -> WireInterval -> BacklogCommand (Either PlanCommandRefusal ())
  MoveCycle :: CycleId -> TrackId -> BacklogCommand (Either PlanCommandRefusal ())
  SetSchedule :: GoalId -> CycleId -> BacklogCommand (Either PlanCommandRefusal ())
  UnsetSchedule :: GoalId -> BacklogCommand ()
  SetDue :: GoalId -> WireDateTime -> BacklogCommand (Either PlanCommandRefusal ())
  UnsetDue :: GoalId -> BacklogCommand ()
  SetCycleOutcome :: CycleId -> Text -> BacklogCommand (Either PlanCommandRefusal ())
  SetGoalOutcome :: GoalId -> Text -> BacklogCommand (Either PlanCommandRefusal ())
  AppendCycleRemark :: CycleId -> CycleRemark -> BacklogCommand (Either PlanCommandRefusal ())
  RemoveCycleRemark :: CycleId -> CycleRemark -> BacklogCommand ()
  FinishCycle :: CycleId -> BacklogCommand (Either PlanCommandRefusal ())
  UnfinishCycle :: CycleId -> BacklogCommand ()
  Bulk :: [SomeBacklogCommand] -> BacklogCommand (Either BatchRejection ())

data SomeBacklogCommand where
  SomeBacklogCommand :: BacklogCommand r -> SomeBacklogCommand

data BatchRejection
  = CommandFailed Int CommandFailure
  | InvalidFinalState InvalidBacklogError
  deriving (Show)

data CommandFailure
  = FailedGoalNotFound GoalNotFoundError
  | NestedBulk
  | FailedPlan PlanCommandRefusal
  deriving (Show)

applyBacklogCommand :: BacklogCommand r -> Plan -> (r, Maybe Plan)
applyBacklogCommand command = case command of
  SetGoal goalId goalData -> total (withBacklog (setGoal goalId goalData))
  RemoveGoal goalId -> total (withBacklog (removeGoal goalId))
  AddDependencyEdge edge -> refusable (withBacklogE (addDependencyEdge edge))
  RemoveDependencyEdge edge -> total (withBacklog (removeDependencyEdge edge))
  SetParent edge -> refusable (withBacklogE (setParent edge))
  UnsetParent goalId -> total (withBacklog (unsetParent goalId))
  SetState goalState goalId -> refusable (withBacklogE (setState goalState goalId))
  AddTrack trackId index ->
    refusedPlan (\plan -> mapLeft RefusedTrackIndexInvalid (addTrack trackId index plan))
  RemoveTrack trackId ->
    refusedPlan (\plan -> mapLeft RefusedTrackNotEmpty (removeTrack trackId plan))
  MoveTrack trackId index ->
    refusedPlan (\plan -> mapMoveTrackError (moveTrack trackId index plan))
  SetTrackScale trackId scale ->
    refusedPlan (\plan -> mapLeft RefusedTrackNotFound (setTrackScale trackId scale plan))
  UnsetTrackScale trackId -> total (unsetTrackScale trackId)
  AddCycle trackId cycleId wireInterval ->
    refusedPlan (addCycleResolved trackId cycleId wireInterval)
  RemoveCycle cycleId -> total (removeCycle cycleId)
  SetCycleInterval cycleId wireInterval ->
    refusedPlan (setCycleIntervalResolved cycleId wireInterval)
  MoveCycle cycleId trackId ->
    refusedPlan (\plan -> mapMoveCycleError (moveCycle cycleId trackId plan))
  SetSchedule goalId cycleId ->
    refusedPlan (\plan -> mapSetScheduleError (setSchedule goalId cycleId plan))
  UnsetSchedule goalId -> total (unsetSchedule goalId)
  SetDue goalId wireDue ->
    refusedPlan (setDueResolved goalId wireDue)
  UnsetDue goalId -> total (unsetDue goalId)
  SetCycleOutcome cycleId outcome ->
    refusedPlan (\plan -> mapLeft RefusedCycleNotFound (setCycleOutcome cycleId outcome plan))
  SetGoalOutcome goalId outcome ->
    refusedPlan (\plan -> mapLeft RefusedGoalNotFound (setGoalOutcome goalId outcome plan))
  AppendCycleRemark cycleId remark ->
    refusedPlan (\plan -> mapLeft RefusedCycleNotFound (appendCycleRemark cycleId remark plan))
  RemoveCycleRemark cycleId remark -> total (removeCycleRemark cycleId remark)
  FinishCycle cycleId ->
    refusedPlan (\plan -> mapLeft RefusedCycleNotFound (finishCycle cycleId plan))
  UnfinishCycle cycleId -> total (unfinishCycle cycleId)
  Bulk commands -> applyBulk commands

addCycleResolved ::
  TrackId ->
  CycleId ->
  WireInterval ->
  Plan ->
  Either PlanCommandRefusal Plan
addCycleResolved trackId cycleId wireInterval plan = do
  interval <- resolveInterval wireInterval
  mapAddCycleError (addCycle trackId cycleId interval plan)

setCycleIntervalResolved ::
  CycleId ->
  WireInterval ->
  Plan ->
  Either PlanCommandRefusal Plan
setCycleIntervalResolved cycleId wireInterval plan = do
  interval <- resolveInterval wireInterval
  mapSetCycleIntervalError (setCycleInterval cycleId interval plan)

setDueResolved :: GoalId -> WireDateTime -> Plan -> Either PlanCommandRefusal Plan
setDueResolved goalId wireDue plan = do
  due <- mapLeft RefusedTimeZoneInvalid (resolveWireDateTime wireDue)
  mapLeft RefusedGoalNotFound (setDue goalId due plan)

resolveInterval :: WireInterval -> Either PlanCommandRefusal CycleInterval
resolveInterval (WireInterval start end) = do
  startTime <- mapLeft RefusedTimeZoneInvalid (resolveWireDateTime start)
  endTime <- mapLeft RefusedTimeZoneInvalid (resolveWireDateTime end)
  pure (CycleInterval startTime endTime)

mapMoveTrackError ::
  Either (Either TrackNotFoundError TrackIndexInvalidError) Plan ->
  Either PlanCommandRefusal Plan
mapMoveTrackError = \case
  Left (Left err) -> Left (RefusedTrackNotFound err)
  Left (Right err) -> Left (RefusedTrackIndexInvalid err)
  Right plan -> Right plan

mapAddCycleError ::
  Either
    ( Either
        TrackNotFoundError
        (Either CycleIntervalInvalidError (Either CycleAlreadyExistsError CycleOverlapError))
    )
    Plan ->
  Either PlanCommandRefusal Plan
mapAddCycleError = \case
  Left (Left err) -> Left (RefusedTrackNotFound err)
  Left (Right (Left err)) -> Left (RefusedCycleIntervalInvalid err)
  Left (Right (Right (Left err))) -> Left (RefusedCycleAlreadyExists err)
  Left (Right (Right (Right err))) -> Left (RefusedCycleOverlap err)
  Right plan -> Right plan

mapSetCycleIntervalError ::
  Either
    (Either CycleNotFoundError (Either CycleIntervalInvalidError CycleOverlapError))
    Plan ->
  Either PlanCommandRefusal Plan
mapSetCycleIntervalError = \case
  Left (Left err) -> Left (RefusedCycleNotFound err)
  Left (Right (Left err)) -> Left (RefusedCycleIntervalInvalid err)
  Left (Right (Right err)) -> Left (RefusedCycleOverlap err)
  Right plan -> Right plan

mapMoveCycleError ::
  Either
    (Either CycleNotFoundError (Either TrackNotFoundError CycleOverlapError))
    Plan ->
  Either PlanCommandRefusal Plan
mapMoveCycleError = \case
  Left (Left err) -> Left (RefusedCycleNotFound err)
  Left (Right (Left err)) -> Left (RefusedTrackNotFound err)
  Left (Right (Right err)) -> Left (RefusedCycleOverlap err)
  Right plan -> Right plan

mapSetScheduleError ::
  Either (Either GoalNotFoundError CycleNotFoundError) Plan ->
  Either PlanCommandRefusal Plan
mapSetScheduleError = \case
  Left (Left err) -> Left (RefusedGoalNotFound err)
  Left (Right err) -> Left (RefusedCycleNotFound err)
  Right plan -> Right plan

mapLeft :: (a -> b) -> Either a c -> Either b c
mapLeft f = either (Left . f) Right

applyBulk :: [SomeBacklogCommand] -> Plan -> (Either BatchRejection (), Maybe Plan)
applyBulk commands start = case foldBulk 0 [] start commands of
  Left rejection -> (Left rejection, Nothing)
  Right (pending, plan) -> case flushEdits 0 pending plan of
    Left rejection -> (Left rejection, Nothing)
    Right plan' -> (Right (), Just plan')

foldBulk ::
  Int ->
  [BacklogEdit] ->
  Plan ->
  [SomeBacklogCommand] ->
  Either BatchRejection ([BacklogEdit], Plan)
foldBulk _ pending plan [] = Right (pending, plan)
foldBulk index pending plan (SomeBacklogCommand command : rest) =
  case command of
    Bulk _ -> Left (CommandFailed index NestedBulk)
    SetGoal goalId payload ->
      foldBulk (index + 1) (pending ++ [EditSetGoal goalId payload]) plan rest
    RemoveGoal goalId ->
      foldBulk (index + 1) (pending ++ [EditRemoveGoal goalId]) plan rest
    AddDependencyEdge edge ->
      foldBulk (index + 1) (pending ++ [EditAddDependency edge]) plan rest
    RemoveDependencyEdge edge ->
      foldBulk (index + 1) (pending ++ [EditRemoveDependency edge]) plan rest
    SetParent edge ->
      foldBulk (index + 1) (pending ++ [EditSetParent edge]) plan rest
    UnsetParent goalId ->
      foldBulk (index + 1) (pending ++ [EditUnsetParent goalId]) plan rest
    SetState status goalId ->
      foldBulk (index + 1) (pending ++ [EditSetState status goalId]) plan rest
    AddTrack trackId trackIndex ->
      applyPlanStep index pending plan rest (AddTrack trackId trackIndex)
    RemoveTrack trackId ->
      applyPlanStep index pending plan rest (RemoveTrack trackId)
    MoveTrack trackId trackIndex ->
      applyPlanStep index pending plan rest (MoveTrack trackId trackIndex)
    SetTrackScale trackId scale ->
      applyPlanStep index pending plan rest (SetTrackScale trackId scale)
    UnsetTrackScale trackId ->
      applyTotalStep index pending plan rest (UnsetTrackScale trackId)
    AddCycle trackId cycleId interval ->
      applyPlanStep index pending plan rest (AddCycle trackId cycleId interval)
    RemoveCycle cycleId ->
      applyTotalStep index pending plan rest (RemoveCycle cycleId)
    SetCycleInterval cycleId interval ->
      applyPlanStep index pending plan rest (SetCycleInterval cycleId interval)
    MoveCycle cycleId trackId ->
      applyPlanStep index pending plan rest (MoveCycle cycleId trackId)
    SetSchedule goalId cycleId ->
      applyPlanStep index pending plan rest (SetSchedule goalId cycleId)
    UnsetSchedule goalId ->
      applyTotalStep index pending plan rest (UnsetSchedule goalId)
    SetDue goalId due ->
      applyPlanStep index pending plan rest (SetDue goalId due)
    UnsetDue goalId ->
      applyTotalStep index pending plan rest (UnsetDue goalId)
    SetCycleOutcome cycleId outcome ->
      applyPlanStep index pending plan rest (SetCycleOutcome cycleId outcome)
    SetGoalOutcome goalId outcome ->
      applyPlanStep index pending plan rest (SetGoalOutcome goalId outcome)
    AppendCycleRemark cycleId remark ->
      applyPlanStep index pending plan rest (AppendCycleRemark cycleId remark)
    RemoveCycleRemark cycleId remark ->
      applyTotalStep index pending plan rest (RemoveCycleRemark cycleId remark)
    FinishCycle cycleId ->
      applyPlanStep index pending plan rest (FinishCycle cycleId)
    UnfinishCycle cycleId ->
      applyTotalStep index pending plan rest (UnfinishCycle cycleId)

applyPlanStep ::
  Int ->
  [BacklogEdit] ->
  Plan ->
  [SomeBacklogCommand] ->
  BacklogCommand (Either PlanCommandRefusal ()) ->
  Either BatchRejection ([BacklogEdit], Plan)
applyPlanStep index pending plan rest command = do
  planAfterEdits <- flushEdits index pending plan
  case applyBacklogCommand command planAfterEdits of
    (Left refusal, Nothing) -> Left (CommandFailed index (FailedPlan refusal))
    (Right (), Just plan') -> foldBulk (index + 1) [] plan' rest
    _ -> Left (CommandFailed index NestedBulk)

applyTotalStep ::
  Int ->
  [BacklogEdit] ->
  Plan ->
  [SomeBacklogCommand] ->
  BacklogCommand () ->
  Either BatchRejection ([BacklogEdit], Plan)
applyTotalStep index pending plan rest command = do
  planAfterEdits <- flushEdits index pending plan
  case applyBacklogCommand command planAfterEdits of
    ((), Just plan') -> foldBulk (index + 1) [] plan' rest
    _ -> Left (CommandFailed index NestedBulk)

flushEdits :: Int -> [BacklogEdit] -> Plan -> Either BatchRejection Plan
flushEdits _ [] plan = Right plan
flushEdits baseIndex edits plan =
  case withBacklogE (applyEdits edits) plan of
    Left (EditGoalNotFound offset err) ->
      Left (CommandFailed (baseIndex + offset) (FailedGoalNotFound err))
    Left (EditInvalidBacklog err) -> Left (InvalidFinalState err)
    Right plan' -> Right plan'

total :: (Plan -> Plan) -> Plan -> ((), Maybe Plan)
total mutation plan = ((), Just (mutation plan))

refusable :: (Plan -> Either rejection Plan) -> Plan -> (Either rejection (), Maybe Plan)
refusable mutation plan = case mutation plan of
  Left rejection -> (Left rejection, Nothing)
  Right plan' -> (Right (), Just plan')

refusedPlan ::
  (Plan -> Either PlanCommandRefusal Plan) ->
  Plan ->
  (Either PlanCommandRefusal (), Maybe Plan)
refusedPlan = refusable

encodeBacklogCommand :: PlanIds e -> BacklogCommand r -> Value
encodeBacklogCommand ids = toJSONViaCodec . toWire ids

toWire :: PlanIds e -> BacklogCommand r -> WireBacklogCommand
toWire ids = \case
  SetGoal goalId payload -> WireSetGoal (renderGoal (planGoalIds ids) goalId) payload
  RemoveGoal goalId -> WireRemoveGoal (renderGoal (planGoalIds ids) goalId)
  AddDependencyEdge edge -> WireAddDependencyEdge (wireDependency (planGoalIds ids) edge)
  RemoveDependencyEdge edge -> WireRemoveDependencyEdge (wireDependency (planGoalIds ids) edge)
  SetParent edge -> WireSetParent (toWireParent (planGoalIds ids) edge)
  UnsetParent goalId -> WireUnsetParent (renderGoal (planGoalIds ids) goalId)
  SetState status goalId -> WireSetState status (renderGoal (planGoalIds ids) goalId)
  AddTrack trackId index -> WireAddTrack (renderTrackId ids trackId) index
  RemoveTrack trackId -> WireRemoveTrack (renderTrackId ids trackId)
  MoveTrack trackId index -> WireMoveTrack (renderTrackId ids trackId) index
  SetTrackScale trackId scale -> WireSetTrackScale (renderTrackId ids trackId) (WireTrackScale scale)
  UnsetTrackScale trackId -> WireUnsetTrackScale (renderTrackId ids trackId)
  AddCycle trackId cycleId interval ->
    WireAddCycle (renderTrackId ids trackId) (renderCycleId ids cycleId) interval
  RemoveCycle cycleId -> WireRemoveCycle (renderCycleId ids cycleId)
  SetCycleInterval cycleId interval ->
    WireSetCycleInterval (renderCycleId ids cycleId) interval
  MoveCycle cycleId trackId ->
    WireMoveCycle (renderCycleId ids cycleId) (renderTrackId ids trackId)
  SetSchedule goalId cycleId ->
    WireSetSchedule
      WirePlacement
        { wirePlacementGoal = renderGoal (planGoalIds ids) goalId,
          wirePlacementCycle = renderCycleId ids cycleId
        }
  UnsetSchedule goalId -> WireUnsetSchedule (renderGoal (planGoalIds ids) goalId)
  SetDue goalId due -> WireSetDue (renderGoal (planGoalIds ids) goalId) due
  UnsetDue goalId -> WireUnsetDue (renderGoal (planGoalIds ids) goalId)
  SetCycleOutcome cycleId outcome ->
    WireSetCycleOutcome (renderCycleId ids cycleId) outcome
  SetGoalOutcome goalId outcome ->
    WireSetGoalOutcome (renderGoal (planGoalIds ids) goalId) outcome
  AppendCycleRemark cycleId remark ->
    WireAppendCycleRemark
      (renderCycleId ids cycleId)
      WireCycleRemark
        { wireRemarkAtMs = remarkAtMs remark,
          wireRemarkText = remarkText remark
        }
  RemoveCycleRemark cycleId remark ->
    WireRemoveCycleRemark
      (renderCycleId ids cycleId)
      WireCycleRemark
        { wireRemarkAtMs = remarkAtMs remark,
          wireRemarkText = remarkText remark
        }
  FinishCycle cycleId -> WireFinishCycle (renderCycleId ids cycleId)
  UnfinishCycle cycleId -> WireUnfinishCycle (renderCycleId ids cycleId)
  Bulk commands -> WireBulk (map (encodeSomeWire ids) commands)

renderGoal :: GoalIds e -> GoalId -> Text
renderGoal ids = renderGoalId ids

encodeSomeWire :: PlanIds e -> SomeBacklogCommand -> WireBacklogCommand
encodeSomeWire ids (SomeBacklogCommand command) = toWire ids command

wireDependency :: GoalIds e -> DependencyEdge -> WireDependencyEdge
wireDependency ids (from `Blocks` to) =
  WireDependencyEdge
    { wireBlocker = renderGoalId ids from,
      wireBlocked = renderGoalId ids to
    }

toWireParent :: GoalIds e -> DependencyEdge -> WireParentEdge
toWireParent ids (child `Blocks` parent) =
  WireParentEdge
    { wireChild = renderGoalId ids child,
      wireParent = renderGoalId ids parent
    }

data BulkPosition = Outer | Inner

parseBacklogCommand :: PlanIds e -> [Key] -> Object -> IdParser e SomeBacklogCommand
parseBacklogCommand ids extra fields = do
  wire <- lift (parseWireBacklogCommand extra (Object fields))
  fromWire ids Outer wire

parseLoggedBacklogCommand :: PlanIds e -> Object -> IdParser e SomeBacklogCommand
parseLoggedBacklogCommand ids fields = do
  wire <- lift (parseWireBacklogCommandFromLog (Object fields))
  fromWire ids Outer wire

fromWire :: PlanIds e -> BulkPosition -> WireBacklogCommand -> IdParser e SomeBacklogCommand
fromWire ids position = \case
  WireSetGoal goal payload ->
    SomeBacklogCommand <$> (SetGoal <$> resolveGoal ids goal <*> pure payload)
  WireRemoveGoal goal ->
    SomeBacklogCommand . RemoveGoal <$> resolveGoal ids goal
  WireAddDependencyEdge edge ->
    SomeBacklogCommand . AddDependencyEdge <$> resolveDependency ids edge
  WireRemoveDependencyEdge edge ->
    SomeBacklogCommand . RemoveDependencyEdge <$> resolveDependency ids edge
  WireSetParent edge ->
    SomeBacklogCommand . SetParent <$> resolveParent ids edge
  WireUnsetParent goal ->
    SomeBacklogCommand . UnsetParent <$> resolveGoal ids goal
  WireSetState status goal ->
    SomeBacklogCommand <$> (SetState status <$> resolveGoal ids goal)
  WireAddTrack track index ->
    SomeBacklogCommand <$> (AddTrack <$> resolveTrack ids track <*> pure index)
  WireRemoveTrack track ->
    SomeBacklogCommand . RemoveTrack <$> resolveTrack ids track
  WireMoveTrack track index ->
    SomeBacklogCommand <$> (MoveTrack <$> resolveTrack ids track <*> pure index)
  WireSetTrackScale track (WireTrackScale scale) ->
    SomeBacklogCommand <$> (SetTrackScale <$> resolveTrack ids track <*> pure scale)
  WireUnsetTrackScale track ->
    SomeBacklogCommand . UnsetTrackScale <$> resolveTrack ids track
  WireAddCycle track cycleText interval ->
    SomeBacklogCommand
      <$> ( AddCycle
              <$> resolveTrack ids track
              <*> resolveCycle ids cycleText
              <*> pure interval
          )
  WireRemoveCycle cycleText ->
    SomeBacklogCommand . RemoveCycle <$> resolveCycle ids cycleText
  WireSetCycleInterval cycleText interval ->
    SomeBacklogCommand
      <$> (SetCycleInterval <$> resolveCycle ids cycleText <*> pure interval)
  WireMoveCycle cycleText track ->
    SomeBacklogCommand
      <$> (MoveCycle <$> resolveCycle ids cycleText <*> resolveTrack ids track)
  WireSetSchedule placement ->
    SomeBacklogCommand
      <$> ( SetSchedule
              <$> resolveGoal ids (wirePlacementGoal placement)
              <*> resolveCycle ids (wirePlacementCycle placement)
          )
  WireUnsetSchedule goal ->
    SomeBacklogCommand . UnsetSchedule <$> resolveGoal ids goal
  WireSetDue goal due ->
    SomeBacklogCommand <$> (SetDue <$> resolveGoal ids goal <*> pure due)
  WireUnsetDue goal ->
    SomeBacklogCommand . UnsetDue <$> resolveGoal ids goal
  WireSetCycleOutcome cycleText outcome ->
    SomeBacklogCommand
      <$> (SetCycleOutcome <$> resolveCycle ids cycleText <*> pure outcome)
  WireSetGoalOutcome goal outcome ->
    SomeBacklogCommand
      <$> (SetGoalOutcome <$> resolveGoal ids goal <*> pure outcome)
  WireAppendCycleRemark cycleText remark ->
    SomeBacklogCommand
      <$> ( AppendCycleRemark
              <$> resolveCycle ids cycleText
              <*> pure
                CycleRemark
                  { remarkAtMs = wireRemarkAtMs remark,
                    remarkText = wireRemarkText remark
                  }
          )
  WireRemoveCycleRemark cycleText remark ->
    SomeBacklogCommand
      <$> ( RemoveCycleRemark
              <$> resolveCycle ids cycleText
              <*> pure
                CycleRemark
                  { remarkAtMs = wireRemarkAtMs remark,
                    remarkText = wireRemarkText remark
                  }
          )
  WireFinishCycle cycleText ->
    SomeBacklogCommand . FinishCycle <$> resolveCycle ids cycleText
  WireUnfinishCycle cycleText ->
    SomeBacklogCommand . UnfinishCycle <$> resolveCycle ids cycleText
  WireBulk commands -> case position of
    Inner -> lift (fail "bulk commands cannot be nested")
    Outer -> do
      steps <- traverse (fromWire ids Inner) commands
      pure (SomeBacklogCommand (Bulk steps))

resolveGoal :: PlanIds e -> Text -> IdParser e GoalId
resolveGoal ids = except . resolveGoalId (planGoalIds ids)

resolveTrack :: PlanIds e -> Text -> IdParser e TrackId
resolveTrack ids = except . resolveTrackId ids

resolveCycle :: PlanIds e -> Text -> IdParser e CycleId
resolveCycle ids = except . resolveCycleId ids

resolveDependency :: PlanIds e -> WireDependencyEdge -> IdParser e DependencyEdge
resolveDependency ids edge =
  Blocks
    <$> resolveGoal ids (wireBlocker edge)
    <*> resolveGoal ids (wireBlocked edge)

resolveParent :: PlanIds e -> WireParentEdge -> IdParser e DependencyEdge
resolveParent ids edge =
  Blocks
    <$> resolveGoal ids (wireChild edge)
    <*> resolveGoal ids (wireParent edge)
