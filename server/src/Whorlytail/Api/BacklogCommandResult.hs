{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.BacklogCommandResult
  ( backlogCommandOutcome,
    encodeBatchRejection,
    encodePlanCommandRefusal,
  )
where

import Autodocodec (toJSONViaCodec)
import Data.Aeson (KeyValue, Value (..), object, (.=))
import Data.Aeson.KeyMap qualified as KeyMap
import Whorlytail.Backlog (GoalNotFoundError (..))
import Whorlytail.BacklogCommand
  ( BacklogCommand (..),
    BatchRejection (..),
    CommandFailure (..),
    PlanCommandRefusal (..),
  )
import Whorlytail.Json
import Whorlytail.Plan
  ( CycleAlreadyExistsError (..),
    CycleId,
    CycleInterval (..),
    CycleIntervalInvalidError (..),
    CycleNotFoundError (..),
    CycleOverlapError (..),
    TrackIndexInvalidError (..),
    TrackNotEmptyError (..),
    TrackNotFoundError (..),
  )
import Whorlytail.Time.Zone (UnknownZone (..))
import Whorlytail.Wire.Plan
  ( WireCycleRow (..),
    WireInterval (..),
  )
import Whorlytail.Wire.Time (encodeDateTime)

backlogCommandOutcome :: PlanIds e -> BacklogCommand r -> r -> Either Value Value
backlogCommandOutcome ids command result = case command of
  SetGoal {} -> accepted
  RemoveGoal {} -> accepted
  AddDependencyEdge {} ->
    refused (either (encodeGoalNotFound (planGoalIds ids)) (encodeDependencyCycle (planGoalIds ids))) result
  RemoveDependencyEdge {} -> accepted
  SetParent {} ->
    refused (either (encodeGoalNotFound (planGoalIds ids)) (encodeDependencyCycle (planGoalIds ids))) result
  UnsetParent {} -> accepted
  SetState {} -> refused (encodeGoalNotFound (planGoalIds ids)) result
  AddTrack {} -> refused (encodePlanCommandRefusal ids) result
  RemoveTrack {} -> refused (encodePlanCommandRefusal ids) result
  MoveTrack {} -> refused (encodePlanCommandRefusal ids) result
  SetTrackScale {} -> refused (encodePlanCommandRefusal ids) result
  UnsetTrackScale {} -> accepted
  AddCycle {} -> refused (encodePlanCommandRefusal ids) result
  RemoveCycle {} -> accepted
  SetCycleInterval {} -> refused (encodePlanCommandRefusal ids) result
  MoveCycle {} -> refused (encodePlanCommandRefusal ids) result
  SetSchedule {} -> refused (encodePlanCommandRefusal ids) result
  UnsetSchedule {} -> accepted
  SetDue {} -> refused (encodePlanCommandRefusal ids) result
  UnsetDue {} -> accepted
  SetCycleOutcome {} -> refused (encodePlanCommandRefusal ids) result
  SetGoalOutcome {} -> refused (encodePlanCommandRefusal ids) result
  AppendCycleRemark {} -> refused (encodePlanCommandRefusal ids) result
  RemoveCycleRemark {} -> accepted
  FinishCycle {} -> refused (encodePlanCommandRefusal ids) result
  UnfinishCycle {} -> accepted
  Bulk {} -> refused (encodeBatchRejection ids) result
  where
    accepted = Right (encodeAccepted ())
    refused encodeRejection = either (Left . encodeRejection) (const accepted)

encodeBatchRejection :: PlanIds e -> BatchRejection -> Value
encodeBatchRejection ids rejection = case rejection of
  CommandFailed index failure -> object ["commandFailed" .= commandFailure ids index failure]
  InvalidFinalState err -> object ["invalidBacklog" .= encodeInvalidBacklog (planGoalIds ids) err]

commandFailure :: PlanIds e -> Int -> CommandFailure -> Value
commandFailure ids index failure =
  object $
    ["index" .= index]
      <> case failure of
        FailedGoalNotFound (GoalNotFound goalId) ->
          ["goalNotFound" .= renderGoalId (planGoalIds ids) goalId]
        NestedBulk -> ["nestedBulk" .= object []]
        FailedPlan refusal -> refusalFields (encodePlanCommandRefusal ids refusal)

refusalFields :: (KeyValue Value kv) => Value -> [kv]
refusalFields (Object fields) =
  KeyMap.foldrWithKey (\key value acc -> (key .= value) : acc) [] fields
refusalFields other = ["planRefusal" .= other]

encodePlanCommandRefusal :: PlanIds e -> PlanCommandRefusal -> Value
encodePlanCommandRefusal ids refusal = case refusal of
  RefusedGoalNotFound err -> encodeGoalNotFound (planGoalIds ids) err
  RefusedTrackNotFound (TrackNotFound trackId) ->
    object ["trackNotFound" .= renderTrackId ids trackId]
  RefusedCycleNotFound (CycleNotFound cycleId) ->
    object ["cycleNotFound" .= renderCycleId ids cycleId]
  RefusedCycleIntervalInvalid (CycleIntervalInvalid interval) ->
    object ["cycleIntervalInvalid" .= toJSONViaCodec (encodeIntervalWire interval)]
  RefusedCycleOverlap (CycleOverlap track existing attempted) ->
    object
      [ "cycleOverlap"
          .= object
            [ "track" .= renderTrackId ids track,
              "existing" .= encodeCycleWitness ids existing,
              "attempted" .= encodeCycleWitness ids attempted
            ]
      ]
  RefusedCycleAlreadyExists (CycleAlreadyExists cycleId) ->
    object ["cycleAlreadyExists" .= renderCycleId ids cycleId]
  RefusedTrackIndexInvalid (TrackIndexInvalid index) ->
    object ["trackIndexInvalid" .= index]
  RefusedTrackNotEmpty (TrackNotEmpty trackId) ->
    object ["trackNotEmpty" .= renderTrackId ids trackId]
  RefusedTimeZoneInvalid (UnknownZone name) ->
    object ["timeZoneInvalid" .= name]

encodeCycleWitness :: PlanIds e -> (CycleId, CycleInterval) -> Value
encodeCycleWitness ids (cycleId, interval) =
  toJSONViaCodec
    WireCycleRow
      { wireCycleId = renderCycleId ids cycleId,
        wireCycleInterval = encodeIntervalWire interval
      }

encodeIntervalWire :: CycleInterval -> WireInterval
encodeIntervalWire (CycleInterval start end) =
  WireInterval (encodeDateTime start) (encodeDateTime end)
