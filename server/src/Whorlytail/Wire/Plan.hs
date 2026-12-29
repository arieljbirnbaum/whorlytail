{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE OverloadedStrings #-}
{-# LANGUAGE TypeApplications #-}

module Whorlytail.Wire.Plan
  ( WireInterval (..),
    WirePlacement (..),
    WireCycleRow (..),
    WireTrackRow (..),
    WireDueRow (..),
    WireCycleRemark (..),
    WireCycleReview (..),
    WireGoalOutcome (..),
    WirePlanSnapshot (..),
    WireTrackScale (..),
    WireTrackScaleRow (..),
    intervalKeys,
    placementKeys,
    cycleRowKeys,
    trackRowKeys,
    dueRowKeys,
    cycleRemarkKeys,
    cycleReviewKeys,
    goalOutcomeKeys,
    planSnapshotKeys,
    wireIntervalCodec,
    wirePlacementCodec,
    wireCycleRowCodec,
    wireTrackRowCodec,
    wireDueRowCodec,
    wireCycleRemarkCodec,
    wireCycleReviewCodec,
    wireGoalOutcomeCodec,
    wirePlanSnapshotCodec,
    parseStoredPlanSnapshot,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    HasObjectCodec (..),
    JSONCodec,
    JSONObjectCodec,
    listCodec,
    parseJSONViaCodec,
    stringConstCodec,
    object,
    requiredField,
    requiredFieldWith,
    (.=),
  )
import Data.Aeson (FromJSON (..), Key, ToJSON (..), Value, withObject, (.:), (.:?))
import Data.Aeson.Types (Parser)
import Data.Int (Int64)
import Data.List.NonEmpty (NonEmpty ((:|)))
import Data.Maybe (fromMaybe)
import Data.Text (Text)
import Whorlytail.Plan (TrackScale, renderTrackScale)
import Whorlytail.Wire (parseJSONClosedVia, parseJSONClosedViaCodec, unexpectedFields)
import Whorlytail.Wire.Backlog
  ( WireDependencyEdge (..),
    WireGoal (..),
    WireParentEdge (..),
  )
import Whorlytail.Wire.Time (WireDateTime, closedDateTimeCodec, wireDateTimeCodec)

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
  objectCodec = intervalFields wireDateTimeCodec

-- Every row that holds a date takes the date's codec: the exported one for the
-- schema, and 'closedDateTimeCodec' for decoding.
intervalFields :: JSONCodec WireDateTime -> JSONObjectCodec WireInterval
intervalFields dates =
  WireInterval
    <$> requiredFieldWith "startTime" dates "Interval start" .= wireStartTime
    <*> requiredFieldWith "endTime" dates "Interval end" .= wireEndTime

instance FromJSON WireInterval where
  parseJSON = parseJSONClosedVia (object "CycleInterval" (intervalFields closedDateTimeCodec)) intervalKeys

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
  objectCodec = cycleRowFields wireDateTimeCodec

cycleRowFields :: JSONCodec WireDateTime -> JSONObjectCodec WireCycleRow
cycleRowFields dates =
  WireCycleRow
    <$> requiredField "cycle" "Cycle id" .= wireCycleId
    <*> requiredFieldWith "interval" (object "CycleInterval" (intervalFields dates)) "Cycle bounds" .= wireCycleInterval

instance FromJSON WireCycleRow where
  parseJSON = parseJSONClosedVia (object "CycleRow" (cycleRowFields closedDateTimeCodec)) cycleRowKeys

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
  objectCodec = trackRowFields wireDateTimeCodec

trackRowFields :: JSONCodec WireDateTime -> JSONObjectCodec WireTrackRow
trackRowFields dates =
  WireTrackRow
    <$> requiredField "track" "Track id" .= wireTrackId
    <*> requiredFieldWith "cycles" (listCodec (object "CycleRow" (cycleRowFields dates))) "Cycles on the track" .= wireTrackCycles

instance FromJSON WireTrackRow where
  parseJSON = parseJSONClosedVia (object "TrackRow" (trackRowFields closedDateTimeCodec)) trackRowKeys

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
  objectCodec = dueRowFields wireDateTimeCodec

dueRowFields :: JSONCodec WireDateTime -> JSONObjectCodec WireDueRow
dueRowFields dates =
  WireDueRow
    <$> requiredField "goal" "Goal with a due" .= wireDueGoal
    <*> requiredFieldWith "due" dates "Due point" .= wireDueAt

instance FromJSON WireDueRow where
  parseJSON = parseJSONClosedVia (object "DueRow" (dueRowFields closedDateTimeCodec)) dueRowKeys

data WireCycleRemark = WireCycleRemark
  { wireRemarkAtMs :: Int64,
    wireRemarkText :: Text
  }
  deriving (Eq, Show)
  deriving (ToJSON) via Autodocodec WireCycleRemark

cycleRemarkKeys :: [Key]
cycleRemarkKeys = ["atMs", "text"]

wireCycleRemarkCodec :: JSONCodec WireCycleRemark
wireCycleRemarkCodec = codec

instance HasCodec WireCycleRemark where
  codec = object "CycleRemark" objectCodec

instance HasObjectCodec WireCycleRemark where
  objectCodec =
    WireCycleRemark
      <$> requiredField "atMs" "Remark instant in Unix milliseconds" .= wireRemarkAtMs
      <*> requiredField "text" "Remark body" .= wireRemarkText

instance FromJSON WireCycleRemark where
  parseJSON = parseJSONClosedViaCodec cycleRemarkKeys

data WireCycleReview = WireCycleReview
  { wireReviewCycle :: Text,
    wireReviewOutcome :: Text,
    wireReviewRemarks :: [WireCycleRemark],
    wireReviewFinished :: Bool
  }
  deriving (Eq, Show)
  deriving (ToJSON) via Autodocodec WireCycleReview

cycleReviewKeys :: [Key]
cycleReviewKeys = ["cycle", "outcome", "remarks", "finished"]

wireCycleReviewCodec :: JSONCodec WireCycleReview
wireCycleReviewCodec = codec

instance HasCodec WireCycleReview where
  codec = object "CycleReview" objectCodec

instance HasObjectCodec WireCycleReview where
  objectCodec =
    WireCycleReview
      <$> requiredField "cycle" "Cycle under review" .= wireReviewCycle
      <*> requiredField "outcome" "Cycle close-out outcome" .= wireReviewOutcome
      <*> requiredField "remarks" "Timestamped cycle remarks" .= wireReviewRemarks
      <*> requiredField "finished" "Whether the cycle is finished" .= wireReviewFinished

instance FromJSON WireCycleReview where
  parseJSON = parseJSONClosedViaCodec cycleReviewKeys

data WireGoalOutcome = WireGoalOutcome
  { wireOutcomeGoal :: Text,
    wireOutcomeText :: Text
  }
  deriving (Eq, Show)
  deriving (ToJSON) via Autodocodec WireGoalOutcome

goalOutcomeKeys :: [Key]
goalOutcomeKeys = ["goal", "outcome"]

wireGoalOutcomeCodec :: JSONCodec WireGoalOutcome
wireGoalOutcomeCodec = codec

instance HasCodec WireGoalOutcome where
  codec = object "GoalOutcome" objectCodec

instance HasObjectCodec WireGoalOutcome where
  objectCodec =
    WireGoalOutcome
      <$> requiredField "goal" "Goal with an outcome" .= wireOutcomeGoal
      <*> requiredField "outcome" "Goal outcome text" .= wireOutcomeText

instance FromJSON WireGoalOutcome where
  parseJSON = parseJSONClosedViaCodec goalOutcomeKeys

newtype WireTrackScale = WireTrackScale TrackScale
  deriving stock (Eq, Show)

instance HasCodec WireTrackScale where
  codec = stringConstCodec (fmap named (minBound :| [succ minBound .. maxBound]))
    where
      named scale = (WireTrackScale scale, renderTrackScale scale)

instance FromJSON WireTrackScale where
  parseJSON = parseJSONViaCodec

data WireTrackScaleRow = WireTrackScaleRow
  { wireScaleTrack :: Text,
    wireScaleValue :: WireTrackScale
  }
  deriving (Eq, Show)
  deriving (ToJSON) via Autodocodec WireTrackScaleRow

instance HasCodec WireTrackScaleRow where
  codec = object "TrackScaleRow" objectCodec

instance HasObjectCodec WireTrackScaleRow where
  objectCodec =
    WireTrackScaleRow
      <$> requiredField "track" "Track with a chosen scale" .= wireScaleTrack
      <*> requiredField "scale" "Chosen track scale" .= wireScaleValue

instance FromJSON WireTrackScaleRow where
  parseJSON = parseJSONClosedViaCodec ["track", "scale"]

data WirePlanSnapshot = WirePlanSnapshot
  { wireSnapshotGoals :: [WireGoal],
    wireSnapshotBlocks :: [WireDependencyEdge],
    wireSnapshotParents :: [WireParentEdge],
    wireSnapshotTracks :: [WireTrackRow],
    wireSnapshotSchedule :: [WirePlacement],
    wireSnapshotDues :: [WireDueRow],
    wireSnapshotCycleReviews :: [WireCycleReview],
    wireSnapshotGoalOutcomes :: [WireGoalOutcome],
    wireSnapshotTrackScales :: [WireTrackScaleRow]
  }
  deriving (Eq, Show)
  deriving (ToJSON) via Autodocodec WirePlanSnapshot

planSnapshotKeys :: [Key]
planSnapshotKeys =
  [ "goals",
    "blocks",
    "parents",
    "tracks",
    "schedule",
    "dues",
    "cycleReviews",
    "goalOutcomes",
    "trackScales"
  ]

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
      <*> requiredField "cycleReviews" "Cycle Review notes" .= wireSnapshotCycleReviews
      <*> requiredField "goalOutcomes" "Goal outcome notes" .= wireSnapshotGoalOutcomes
      <*> requiredField "trackScales" "Chosen track scales" .= wireSnapshotTrackScales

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
      <*> o .: "cycleReviews"
      <*> o .: "goalOutcomes"
      <*> o .: "trackScales"

-- | Decode a stored snapshot. Older rows may omit Review fields; live wire requires them.
parseStoredPlanSnapshot :: Value -> Parser WirePlanSnapshot
parseStoredPlanSnapshot = withObject "PlanSnapshot" $ \o -> do
  unexpectedFields planSnapshotKeys o
  cycleReviews <- o .:? "cycleReviews"
  goalOutcomes <- o .:? "goalOutcomes"
  trackScales <- o .:? "trackScales"
  WirePlanSnapshot
    <$> o .: "goals"
    <*> o .: "blocks"
    <*> o .: "parents"
    <*> o .: "tracks"
    <*> o .: "schedule"
    <*> o .: "dues"
    <*> pure (fromMaybe [] cycleReviews)
    <*> pure (fromMaybe [] goalOutcomes)
    <*> pure (fromMaybe [] trackScales)
