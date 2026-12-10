{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE OverloadedStrings #-}
{-# LANGUAGE TypeApplications #-}

module Whorlytail.Wire.Plan
  ( WireInterval (..),
    WirePlacement (..),
    WireCycleRow (..),
    WireTrackRow (..),
    WireDueRow (..),
    WirePlanSnapshot (..),
    intervalKeys,
    placementKeys,
    cycleRowKeys,
    trackRowKeys,
    dueRowKeys,
    planSnapshotKeys,
    wireIntervalCodec,
    wirePlacementCodec,
    wireCycleRowCodec,
    wireTrackRowCodec,
    wireDueRowCodec,
    wirePlanSnapshotCodec,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    HasObjectCodec (..),
    JSONCodec,
    object,
    requiredField,
    requiredFieldWith,
    (.=),
  )
import Data.Aeson (FromJSON (..), Key, ToJSON (..), withObject, (.:))
import Data.Text (Text)
import Whorlytail.Wire (parseJSONClosedViaCodec, unexpectedFields)
import Whorlytail.Wire.Backlog
  ( WireDependencyEdge (..),
    WireGoal (..),
    WireParentEdge (..),
  )
import Whorlytail.Wire.Time (WireDateTime, wireDateTimeCodec)

data WireInterval = WireInterval
  { wireStartTime :: WireDateTime,
    wireEndTime :: WireDateTime
  }
  deriving (Eq, Show)
  deriving (ToJSON) via Autodocodec WireInterval

intervalKeys :: [Key]
intervalKeys = ["startTime", "endTime"]

wireIntervalCodec :: JSONCodec WireInterval
wireIntervalCodec = codec

instance HasCodec WireInterval where
  codec = object "CycleInterval" objectCodec

instance HasObjectCodec WireInterval where
  objectCodec =
    WireInterval
      <$> requiredFieldWith "startTime" wireDateTimeCodec "Interval start" .= wireStartTime
      <*> requiredFieldWith "endTime" wireDateTimeCodec "Interval end" .= wireEndTime

instance FromJSON WireInterval where
  parseJSON = parseJSONClosedViaCodec intervalKeys

data WirePlacement = WirePlacement
  { wirePlacementGoal :: Text,
    wirePlacementCycle :: Text
  }
  deriving (Eq, Show)
  deriving (ToJSON) via Autodocodec WirePlacement

placementKeys :: [Key]
placementKeys = ["goal", "cycle"]

wirePlacementCodec :: JSONCodec WirePlacement
wirePlacementCodec = codec

instance HasCodec WirePlacement where
  codec = object "SchedulePlacement" objectCodec

instance HasObjectCodec WirePlacement where
  objectCodec =
    WirePlacement
      <$> requiredField "goal" "Scheduled goal" .= wirePlacementGoal
      <*> requiredField "cycle" "Target cycle" .= wirePlacementCycle

instance FromJSON WirePlacement where
  parseJSON = parseJSONClosedViaCodec placementKeys

data WireCycleRow = WireCycleRow
  { wireCycleId :: Text,
    wireCycleInterval :: WireInterval
  }
  deriving (Eq, Show)
  deriving (ToJSON) via Autodocodec WireCycleRow

cycleRowKeys :: [Key]
cycleRowKeys = ["cycle", "interval"]

wireCycleRowCodec :: JSONCodec WireCycleRow
wireCycleRowCodec = codec

instance HasCodec WireCycleRow where
  codec = object "CycleRow" objectCodec

instance HasObjectCodec WireCycleRow where
  objectCodec =
    WireCycleRow
      <$> requiredField "cycle" "Cycle id" .= wireCycleId
      <*> requiredField "interval" "Cycle bounds" .= wireCycleInterval

instance FromJSON WireCycleRow where
  parseJSON = parseJSONClosedViaCodec cycleRowKeys

data WireTrackRow = WireTrackRow
  { wireTrackId :: Text,
    wireTrackCycles :: [WireCycleRow]
  }
  deriving (Eq, Show)
  deriving (ToJSON) via Autodocodec WireTrackRow

trackRowKeys :: [Key]
trackRowKeys = ["track", "cycles"]

wireTrackRowCodec :: JSONCodec WireTrackRow
wireTrackRowCodec = codec

instance HasCodec WireTrackRow where
  codec = object "TrackRow" objectCodec

instance HasObjectCodec WireTrackRow where
  objectCodec =
    WireTrackRow
      <$> requiredField "track" "Track id" .= wireTrackId
      <*> requiredField "cycles" "Cycles on the track" .= wireTrackCycles

instance FromJSON WireTrackRow where
  parseJSON = parseJSONClosedViaCodec trackRowKeys

data WireDueRow = WireDueRow
  { wireDueGoal :: Text,
    wireDueAt :: WireDateTime
  }
  deriving (Eq, Show)
  deriving (ToJSON) via Autodocodec WireDueRow

dueRowKeys :: [Key]
dueRowKeys = ["goal", "due"]

wireDueRowCodec :: JSONCodec WireDueRow
wireDueRowCodec = codec

instance HasCodec WireDueRow where
  codec = object "DueRow" objectCodec

instance HasObjectCodec WireDueRow where
  objectCodec =
    WireDueRow
      <$> requiredField "goal" "Goal with a due" .= wireDueGoal
      <*> requiredFieldWith "due" wireDateTimeCodec "Due point" .= wireDueAt

instance FromJSON WireDueRow where
  parseJSON = parseJSONClosedViaCodec dueRowKeys

data WirePlanSnapshot = WirePlanSnapshot
  { wireSnapshotGoals :: [WireGoal],
    wireSnapshotBlocks :: [WireDependencyEdge],
    wireSnapshotParents :: [WireParentEdge],
    wireSnapshotTracks :: [WireTrackRow],
    wireSnapshotSchedule :: [WirePlacement],
    wireSnapshotDues :: [WireDueRow]
  }
  deriving (Eq, Show)
  deriving (ToJSON) via Autodocodec WirePlanSnapshot

planSnapshotKeys :: [Key]
planSnapshotKeys = ["goals", "blocks", "parents", "tracks", "schedule", "dues"]

wirePlanSnapshotCodec :: JSONCodec WirePlanSnapshot
wirePlanSnapshotCodec = codec

instance HasCodec WirePlanSnapshot where
  codec = object "PlanSnapshot" objectCodec

instance HasObjectCodec WirePlanSnapshot where
  objectCodec =
    WirePlanSnapshot
      <$> requiredField "goals" "Goals in the plan backlog" .= wireSnapshotGoals
      <*> requiredField "blocks" "Dependency edges" .= wireSnapshotBlocks
      <*> requiredField "parents" "Parent links" .= wireSnapshotParents
      <*> requiredField "tracks" "Tracks in display order" .= wireSnapshotTracks
      <*> requiredField "schedule" "Goal schedule placements" .= wireSnapshotSchedule
      <*> requiredField "dues" "Goal due points" .= wireSnapshotDues

instance FromJSON WirePlanSnapshot where
  parseJSON = withObject "PlanSnapshot" $ \o -> do
    unexpectedFields planSnapshotKeys o
    WirePlanSnapshot
      <$> o .: "goals"
      <*> o .: "blocks"
      <*> o .: "parents"
      <*> o .: "tracks"
      <*> o .: "schedule"
      <*> o .: "dues"
