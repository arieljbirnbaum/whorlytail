{-# LANGUAGE DerivingStrategies #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Closed structured domain rejection objects under @"rejected"@.
module Whorlytail.Wire.Rejection
  ( WireRejectionName (..),
    WireStructuredRejection (..),
    encodeRejectionName,
    structuredRejectionCodec,
    rejectionValueCodec,
  )
where

import Autodocodec
  ( HasCodec (..),
    HasObjectCodec (..),
    JSONCodec,
    ObjectCodec,
    dimapCodec,
    disjointEitherCodec,
    disjointMatchChoicesCodec,
    object,
    parseJSONVia,
    pureCodec,
    requiredField,
    requiredFieldWith,
    stringConstCodec,
    toJSONViaCodec,
    (.=),
  )
import Data.Aeson (Value (..))
import Data.Aeson.Types (parseMaybe)
import Data.Int (Int64)
import Data.List.NonEmpty (NonEmpty ((:|)))
import Data.Text (Text)
import Data.Time (UTCTime (..))
import Data.Time.Calendar (Day (ModifiedJulianDay))
import Whorlytail.Wire.Backlog (WireDependencyEdge, WireParentEdge (..))
import Whorlytail.Wire.Plan (WireCycleRow (..), WireInterval (..))
import Whorlytail.Wire.Time (WireDateTime (..))

-- | Refusals that carry nothing but their reason.
data WireRejectionName
  = WireCurrentPasswordWrong
  | WireEmailAddressTaken
  | WireEmailMalformed
  | WireEmailTokenInvalid
  | WireEmailTooLong
  | WireInvalidCredentials
  | WireInviteInvalid
  | WirePasswordTooLong
  | WirePasswordTooShort
  | WirePlanIdTaken
  | WireResetTokenInvalid
  | WireTimeZoneInvalid
  | WireUnknownPlan
  | WireUsernameInvalid
  | WireUsernameTaken
  deriving stock (Bounded, Enum, Eq, Show)

rejectionName :: WireRejectionName -> Text
rejectionName = \case
  WireCurrentPasswordWrong -> "currentPasswordWrong"
  WireEmailAddressTaken -> "emailAddressTaken"
  WireEmailMalformed -> "emailMalformed"
  WireEmailTokenInvalid -> "emailTokenInvalid"
  WireEmailTooLong -> "emailTooLong"
  WireInvalidCredentials -> "invalidCredentials"
  WireInviteInvalid -> "inviteInvalid"
  WirePasswordTooLong -> "passwordTooLong"
  WirePasswordTooShort -> "passwordTooShort"
  WirePlanIdTaken -> "planIdTaken"
  WireResetTokenInvalid -> "resetTokenInvalid"
  WireTimeZoneInvalid -> "timeZoneInvalid"
  WireUnknownPlan -> "unknownPlan"
  WireUsernameInvalid -> "usernameInvalid"
  WireUsernameTaken -> "usernameTaken"

instance HasCodec WireRejectionName where
  codec = stringConstCodec (fmap named (minBound :| [succ minBound ..]))
    where
      named name = (name, rejectionName name)

encodeRejectionName :: WireRejectionName -> Value
encodeRejectionName = toJSONViaCodec

-- | Structured (object) domain rejection forms produced by the server.
data WireStructuredRejection
  = WireRejectionGoalNotFound Text
  | WireRejectionDependencyCycle [WireDependencyEdge]
  | WireRejectionUnknownGoal Text
  | WireRejectionEmptyBlockSet Text
  | WireRejectionParentWithoutBlock WireParentEdge
  | WireRejectionTrackNotFound Text
  | WireRejectionCycleNotFound Text
  | WireRejectionCycleIntervalInvalid WireInterval
  | WireRejectionCycleAlreadyExists Text
  | WireRejectionTrackIndexInvalid Int64
  | WireRejectionTrackNotEmpty Text
  | WireRejectionTimeZoneInvalid Text
  | WireRejectionCycleOverlap WireCycleOverlap
  | WireRejectionCommandFailed WireCommandFailed
  | WireRejectionInvalidBacklog WireInvalidBacklog
  deriving stock (Eq, Show)

data WireCycleOverlap = WireCycleOverlap
  { wireOverlapTrack :: Text,
    wireOverlapExisting :: WireCycleRow,
    wireOverlapAttempted :: WireCycleRow
  }
  deriving stock (Eq, Show)

-- | Flat @commandFailed@ body: @index@ plus one failure field.
data WireCommandFailed
  = WireFailedGoalNotFound Int64 Text
  | WireFailedNestedBulk Int64
  | WireFailedTrackNotFound Int64 Text
  | WireFailedCycleNotFound Int64 Text
  | WireFailedCycleIntervalInvalid Int64 WireInterval
  | WireFailedCycleAlreadyExists Int64 Text
  | WireFailedTrackIndexInvalid Int64 Int64
  | WireFailedTrackNotEmpty Int64 Text
  | WireFailedTimeZoneInvalid Int64 Text
  | WireFailedCycleOverlap Int64 WireCycleOverlap
  deriving stock (Eq, Show)

data WireInvalidBacklog
  = WireInvalidUnknownGoal Text
  | WireInvalidEmptyBlockSet Text
  | WireInvalidParentWithoutBlock WireParentEdge
  | WireInvalidDependencyCycle [WireDependencyEdge]
  deriving stock (Eq, Show)

placeholderInstant :: UTCTime
placeholderInstant = UTCTime (ModifiedJulianDay 0) 0

placeholderInterval :: WireInterval
placeholderInterval =
  WireInterval (WireFixed placeholderInstant "UTC") (WireFixed placeholderInstant "UTC")

placeholderCycleRow :: WireCycleRow
placeholderCycleRow = WireCycleRow "" placeholderInterval

placeholderOverlap :: WireCycleOverlap
placeholderOverlap = WireCycleOverlap "" placeholderCycleRow placeholderCycleRow

structuredRejectionCodec :: JSONCodec WireStructuredRejection
structuredRejectionCodec = codec

-- | Domain rejection payload: a name or a closed structured object.
rejectionValueCodec :: JSONCodec Value
rejectionValueCodec =
  dimapCodec toRejectionValue fromRejectionValue $
    disjointEitherCodec codec structuredRejectionCodec
  where
    toRejectionValue :: Either WireRejectionName WireStructuredRejection -> Value
    toRejectionValue = either encodeRejectionName toJSONViaCodec
    fromRejectionValue :: Value -> Either WireRejectionName WireStructuredRejection
    fromRejectionValue value =
      case (parseMaybe (parseJSONVia codec) value, parseMaybe (parseJSONVia structuredRejectionCodec) value) of
        (Just name, _) -> Left name
        (Nothing, Just structured) -> Right structured
        (Nothing, Nothing) -> Right (WireRejectionGoalNotFound "")

instance HasCodec WireCycleOverlap where
  codec = object "CycleOverlap" objectCodec

instance HasObjectCodec WireCycleOverlap where
  objectCodec =
    WireCycleOverlap
      <$> requiredField "track" "Track that would overlap" .= wireOverlapTrack
      <*> requiredField "existing" "Existing cycle on the track" .= wireOverlapExisting
      <*> requiredField "attempted" "Attempted cycle interval" .= wireOverlapAttempted

instance HasCodec WireInvalidBacklog where
  codec =
    disjointMatchChoicesCodec
      [ (matchUnknown, object "UnknownGoal" unknownGoal),
        (matchEmpty, object "EmptyBlockSet" emptyBlocks),
        (matchParent, object "ParentWithoutBlock" parentMissing)
      ]
      (object "DependencyCycle" invalidCycle)
    where
      unknownGoal =
        WireInvalidUnknownGoal
          <$> requiredField "unknownGoal" "Goal missing from blocks" .= \case
            WireInvalidUnknownGoal goal -> goal
            _ -> ""
      emptyBlocks =
        WireInvalidEmptyBlockSet
          <$> requiredField "emptyBlockSet" "Goal with empty block set" .= \case
            WireInvalidEmptyBlockSet goal -> goal
            _ -> ""
      parentMissing =
        WireInvalidParentWithoutBlock
          <$> requiredField "parentWithoutBlock" "Parent edge without a block" .= \case
            WireInvalidParentWithoutBlock edge -> edge
            _ -> WireParentEdge "" ""
      invalidCycle =
        WireInvalidDependencyCycle
          <$> requiredField "dependencyCycle" "Cycle among blocks" .= \case
            WireInvalidDependencyCycle edges -> edges
            _ -> []
      matchUnknown = \case
        detail@WireInvalidUnknownGoal {} -> Just detail
        _ -> Nothing
      matchEmpty = \case
        detail@WireInvalidEmptyBlockSet {} -> Just detail
        _ -> Nothing
      matchParent = \case
        detail@WireInvalidParentWithoutBlock {} -> Just detail
        _ -> Nothing

instance HasCodec WireCommandFailed where
  codec =
    disjointMatchChoicesCodec
      [ (matchGoal, object "FailedGoalNotFound" goal),
        (matchNested, object "FailedNestedBulk" nested),
        (matchTrack, object "FailedTrackNotFound" track),
        (matchCycle, object "FailedCycleNotFound" cycleId),
        (matchInterval, object "FailedCycleIntervalInvalid" interval),
        (matchExists, object "FailedCycleAlreadyExists" exists),
        (matchIndex, object "FailedTrackIndexInvalid" badIndex),
        (matchNotEmpty, object "FailedTrackNotEmpty" notEmpty),
        (matchZone, object "FailedTimeZoneInvalid" zone)
      ]
      (object "FailedCycleOverlap" overlap)
    where
      indexField = requiredField "index" "Failed command index"
      goal =
        WireFailedGoalNotFound
          <$> indexField .= \case
            WireFailedGoalNotFound index _ -> index
            _ -> 0
          <*> requiredField "goalNotFound" "Missing goal" .= \case
            WireFailedGoalNotFound _ goalId -> goalId
            _ -> ""
      nested =
        (\index () -> WireFailedNestedBulk index)
          <$> indexField .= \case
            WireFailedNestedBulk index -> index
            _ -> 0
          <*> requiredFieldWithEmpty "nestedBulk" "Nested bulk is refused" .= const ()
      track =
        WireFailedTrackNotFound
          <$> indexField .= \case
            WireFailedTrackNotFound index _ -> index
            _ -> 0
          <*> requiredField "trackNotFound" "Missing track" .= \case
            WireFailedTrackNotFound _ trackId -> trackId
            _ -> ""
      cycleId =
        WireFailedCycleNotFound
          <$> indexField .= \case
            WireFailedCycleNotFound index _ -> index
            _ -> 0
          <*> requiredField "cycleNotFound" "Missing cycle" .= \case
            WireFailedCycleNotFound _ c -> c
            _ -> ""
      interval =
        WireFailedCycleIntervalInvalid
          <$> indexField .= \case
            WireFailedCycleIntervalInvalid index _ -> index
            _ -> 0
          <*> requiredField "cycleIntervalInvalid" "Invalid cycle interval" .= \case
            WireFailedCycleIntervalInvalid _ i -> i
            _ -> placeholderInterval
      exists =
        WireFailedCycleAlreadyExists
          <$> indexField .= \case
            WireFailedCycleAlreadyExists index _ -> index
            _ -> 0
          <*> requiredField "cycleAlreadyExists" "Cycle already present" .= \case
            WireFailedCycleAlreadyExists _ c -> c
            _ -> ""
      badIndex =
        WireFailedTrackIndexInvalid
          <$> indexField .= \case
            WireFailedTrackIndexInvalid index _ -> index
            _ -> 0
          <*> requiredField "trackIndexInvalid" "Bad track index" .= \case
            WireFailedTrackIndexInvalid _ i -> i
            _ -> 0
      notEmpty =
        WireFailedTrackNotEmpty
          <$> indexField .= \case
            WireFailedTrackNotEmpty index _ -> index
            _ -> 0
          <*> requiredField "trackNotEmpty" "Track still has cycles" .= \case
            WireFailedTrackNotEmpty _ t -> t
            _ -> ""
      zone =
        WireFailedTimeZoneInvalid
          <$> indexField .= \case
            WireFailedTimeZoneInvalid index _ -> index
            _ -> 0
          <*> requiredField "timeZoneInvalid" "Unknown time zone" .= \case
            WireFailedTimeZoneInvalid _ z -> z
            _ -> ""
      overlap =
        WireFailedCycleOverlap
          <$> indexField .= \case
            WireFailedCycleOverlap index _ -> index
            _ -> 0
          <*> requiredField "cycleOverlap" "Overlapping cycles" .= \case
            WireFailedCycleOverlap _ o -> o
            _ -> placeholderOverlap
      matchGoal = \case
        detail@WireFailedGoalNotFound {} -> Just detail
        _ -> Nothing
      matchNested = \case
        detail@WireFailedNestedBulk {} -> Just detail
        _ -> Nothing
      matchTrack = \case
        detail@WireFailedTrackNotFound {} -> Just detail
        _ -> Nothing
      matchCycle = \case
        detail@WireFailedCycleNotFound {} -> Just detail
        _ -> Nothing
      matchInterval = \case
        detail@WireFailedCycleIntervalInvalid {} -> Just detail
        _ -> Nothing
      matchExists = \case
        detail@WireFailedCycleAlreadyExists {} -> Just detail
        _ -> Nothing
      matchIndex = \case
        detail@WireFailedTrackIndexInvalid {} -> Just detail
        _ -> Nothing
      matchNotEmpty = \case
        detail@WireFailedTrackNotEmpty {} -> Just detail
        _ -> Nothing
      matchZone = \case
        detail@WireFailedTimeZoneInvalid {} -> Just detail
        _ -> Nothing

requiredFieldWithEmpty :: Text -> Text -> ObjectCodec input ()
requiredFieldWithEmpty key doc =
  requiredFieldWith key (object "EmptyObject" (pureCodec ())) doc

instance HasCodec WireStructuredRejection where
  codec =
    disjointMatchChoicesCodec
      [ (matchGoal, object "GoalNotFound" goal),
        (matchDepCycle, object "DependencyCycle" depCycle),
        (matchUnknown, object "UnknownGoal" unknownGoal),
        (matchEmpty, object "EmptyBlockSet" emptyBlocks),
        (matchParent, object "ParentWithoutBlock" parentMissing),
        (matchTrack, object "TrackNotFound" track),
        (matchCycle, object "CycleNotFound" cycleId),
        (matchInterval, object "CycleIntervalInvalid" interval),
        (matchExists, object "CycleAlreadyExists" exists),
        (matchIndex, object "TrackIndexInvalid" badIndex),
        (matchNotEmpty, object "TrackNotEmpty" notEmpty),
        (matchZone, object "TimeZoneInvalid" zone),
        (matchOverlap, object "CycleOverlapRejection" overlap),
        (matchFailed, object "CommandFailed" failed)
      ]
      (object "InvalidBacklog" invalid)
    where
      goal =
        WireRejectionGoalNotFound
          <$> requiredField "goalNotFound" "Missing goal" .= \case
            WireRejectionGoalNotFound g -> g
            _ -> ""
      depCycle =
        WireRejectionDependencyCycle
          <$> requiredField "dependencyCycle" "Dependency cycle witness" .= \case
            WireRejectionDependencyCycle edges -> edges
            _ -> []
      unknownGoal =
        WireRejectionUnknownGoal
          <$> requiredField "unknownGoal" "Goal missing from blocks" .= \case
            WireRejectionUnknownGoal g -> g
            _ -> ""
      emptyBlocks =
        WireRejectionEmptyBlockSet
          <$> requiredField "emptyBlockSet" "Goal with empty block set" .= \case
            WireRejectionEmptyBlockSet g -> g
            _ -> ""
      parentMissing =
        WireRejectionParentWithoutBlock
          <$> requiredField "parentWithoutBlock" "Parent edge without a block" .= \case
            WireRejectionParentWithoutBlock edge -> edge
            _ -> WireParentEdge "" ""
      track =
        WireRejectionTrackNotFound
          <$> requiredField "trackNotFound" "Missing track" .= \case
            WireRejectionTrackNotFound t -> t
            _ -> ""
      cycleId =
        WireRejectionCycleNotFound
          <$> requiredField "cycleNotFound" "Missing cycle" .= \case
            WireRejectionCycleNotFound c -> c
            _ -> ""
      interval =
        WireRejectionCycleIntervalInvalid
          <$> requiredField "cycleIntervalInvalid" "Invalid cycle interval" .= \case
            WireRejectionCycleIntervalInvalid i -> i
            _ -> placeholderInterval
      exists =
        WireRejectionCycleAlreadyExists
          <$> requiredField "cycleAlreadyExists" "Cycle already present" .= \case
            WireRejectionCycleAlreadyExists c -> c
            _ -> ""
      badIndex =
        WireRejectionTrackIndexInvalid
          <$> requiredField "trackIndexInvalid" "Bad track index" .= \case
            WireRejectionTrackIndexInvalid i -> i
            _ -> 0
      notEmpty =
        WireRejectionTrackNotEmpty
          <$> requiredField "trackNotEmpty" "Track still has cycles" .= \case
            WireRejectionTrackNotEmpty t -> t
            _ -> ""
      zone =
        WireRejectionTimeZoneInvalid
          <$> requiredField "timeZoneInvalid" "Unknown time zone" .= \case
            WireRejectionTimeZoneInvalid z -> z
            _ -> ""
      overlap =
        WireRejectionCycleOverlap
          <$> requiredField "cycleOverlap" "Overlapping cycles" .= \case
            WireRejectionCycleOverlap o -> o
            _ -> placeholderOverlap
      failed =
        WireRejectionCommandFailed
          <$> requiredField "commandFailed" "Bulk command failure" .= \case
            WireRejectionCommandFailed body -> body
            _ -> WireFailedGoalNotFound 0 ""
      invalid =
        WireRejectionInvalidBacklog
          <$> requiredField "invalidBacklog" "Invalid final backlog" .= \case
            WireRejectionInvalidBacklog body -> body
            _ -> WireInvalidUnknownGoal ""
      matchGoal = \case
        detail@WireRejectionGoalNotFound {} -> Just detail
        _ -> Nothing
      matchDepCycle = \case
        detail@WireRejectionDependencyCycle {} -> Just detail
        _ -> Nothing
      matchUnknown = \case
        detail@WireRejectionUnknownGoal {} -> Just detail
        _ -> Nothing
      matchEmpty = \case
        detail@WireRejectionEmptyBlockSet {} -> Just detail
        _ -> Nothing
      matchParent = \case
        detail@WireRejectionParentWithoutBlock {} -> Just detail
        _ -> Nothing
      matchTrack = \case
        detail@WireRejectionTrackNotFound {} -> Just detail
        _ -> Nothing
      matchCycle = \case
        detail@WireRejectionCycleNotFound {} -> Just detail
        _ -> Nothing
      matchInterval = \case
        detail@WireRejectionCycleIntervalInvalid {} -> Just detail
        _ -> Nothing
      matchExists = \case
        detail@WireRejectionCycleAlreadyExists {} -> Just detail
        _ -> Nothing
      matchIndex = \case
        detail@WireRejectionTrackIndexInvalid {} -> Just detail
        _ -> Nothing
      matchNotEmpty = \case
        detail@WireRejectionTrackNotEmpty {} -> Just detail
        _ -> Nothing
      matchZone = \case
        detail@WireRejectionTimeZoneInvalid {} -> Just detail
        _ -> Nothing
      matchOverlap = \case
        detail@WireRejectionCycleOverlap {} -> Just detail
        _ -> Nothing
      matchFailed = \case
        detail@WireRejectionCommandFailed {} -> Just detail
        _ -> Nothing
