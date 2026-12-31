{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Wire.Command
  ( WireBacklogCommand (..),
    WireBacklogStep (..),
    backlogCommandUnion,
    commandKeys,
    legacyFlatDependencyKeys,
    parseWireBacklogCommand,
    parseWireBacklogCommandFromLog,
    wireBacklogCommandCodec,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    HasObjectCodec (..),
    JSONCodec,
    JSONObjectCodec,
    dimapCodec,
    listCodec,
    mapToDecoder,
    mapToEncoder,
    object,
    parseJSONVia,
    requiredField,
    requiredFieldWith,
    (.=),
  )
import Data.Aeson (Key, Object, ToJSON (..), Value, withObject, (.:))
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (Parser)
import Data.HashMap.Strict qualified as HashMap
import Data.Text (Text)
import Whorlytail.Backlog (GoalPayload (..), GoalStatus)
import Whorlytail.Wire (unexpectedFields)
import Whorlytail.Wire.Backlog
  ( WireDependencyEdge (..),
    WireParentEdge (..),
    goalPayloadObjectCodec,
    goalStatusCodec,
  )
import Whorlytail.Wire.Plan
  ( WireCycleRemark,
    WireInterval,
    WirePlacement (..),
    WireTrackScale,
    wireCycleRemarkCodec,
    wireIntervalCodec,
  )
import Whorlytail.Wire.Time (WireDateTime, wireDateTimeCodec)
import Whorlytail.Wire.Union (CommandUnion (..), commandUnionCodec)

data WireBacklogCommand
  = WireSetGoal Text GoalPayload
  | WireRemoveGoal Text
  | WireAddDependencyEdge WireDependencyEdge
  | WireRemoveDependencyEdge WireDependencyEdge
  | WireSetParent WireParentEdge
  | WireUnsetParent Text
  | WireSetState GoalStatus Text
  | WireAddTrack Text Int
  | WireRemoveTrack Text
  | WireMoveTrack Text Int
  | WireSetTrackScale Text WireTrackScale
  | WireUnsetTrackScale Text
  | WireAddCycle Text Text WireInterval
  | WireRemoveCycle Text
  | WireSetCycleInterval Text WireInterval
  | WireMoveCycle Text Text
  | WireSetSchedule WirePlacement
  | WireUnsetSchedule Text
  | WireSetDue Text WireDateTime
  | WireUnsetDue Text
  | WireSetCycleOutcome Text Text
  | WireSetGoalOutcome Text Text
  | WireAppendCycleRemark Text WireCycleRemark
  | WireRemoveCycleRemark Text WireCycleRemark
  | WireFinishCycle Text
  | WireUnfinishCycle Text
  | WireBulk [WireBacklogCommand]
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireBacklogCommand

commandKeys :: Text -> Maybe [Key]
commandKeys = \case
  "setGoal" -> Just ["command", "goal", "title", "description"]
  "removeGoal" -> Just ["command", "goal"]
  "addDependencyEdge" -> Just ["command", "edge"]
  "removeDependencyEdge" -> Just ["command", "edge"]
  "setParent" -> Just ["command", "child", "parent"]
  "unsetParent" -> Just ["command", "goal"]
  "setState" -> Just ["command", "state", "goal"]
  "addTrack" -> Just ["command", "track", "index"]
  "removeTrack" -> Just ["command", "track"]
  "moveTrack" -> Just ["command", "track", "index"]
  "setTrackScale" -> Just ["command", "track", "scale"]
  "unsetTrackScale" -> Just ["command", "track"]
  "addCycle" -> Just ["command", "track", "cycle", "interval"]
  "removeCycle" -> Just ["command", "cycle"]
  "setCycleInterval" -> Just ["command", "cycle", "interval"]
  "moveCycle" -> Just ["command", "cycle", "track"]
  "setSchedule" -> Just ["command", "placement"]
  "unsetSchedule" -> Just ["command", "goal"]
  "setDue" -> Just ["command", "goal", "due"]
  "unsetDue" -> Just ["command", "goal"]
  "setCycleOutcome" -> Just ["command", "cycle", "outcome"]
  "setGoalOutcome" -> Just ["command", "goal", "outcome"]
  "appendCycleRemark" -> Just ["command", "cycle", "remark"]
  "removeCycleRemark" -> Just ["command", "cycle", "remark"]
  "finishCycle" -> Just ["command", "cycle"]
  "unfinishCycle" -> Just ["command", "cycle"]
  "bulk" -> Just ["command", "commands"]
  _ -> Nothing

legacyFlatDependencyKeys :: [Key]
legacyFlatDependencyKeys = ["command", "blocker", "blocked"]

wireBacklogCommandCodec :: JSONCodec WireBacklogCommand
wireBacklogCommandCodec = codec

instance HasCodec WireBacklogCommand where
  codec = object "BacklogCommand" objectCodec

instance HasObjectCodec WireBacklogCommand where
  objectCodec = commandUnionCodec backlogCommandUnion

-- | One entry of a bulk: every command but another bulk.
newtype WireBacklogStep = WireBacklogStep WireBacklogCommand
  deriving stock (Eq, Show)

instance HasCodec WireBacklogStep where
  codec = dimapCodec WireBacklogStep (\(WireBacklogStep step) -> step) backlogStepCodec

-- Encodes a nested bulk like any other command, which is what the server then refuses.
backlogStepCodec :: JSONCodec WireBacklogCommand
backlogStepCodec =
  object "BacklogStep" $
    commandUnionCodec
      backlogCommandUnion {commandDecoders = HashMap.delete "bulk" (commandDecoders backlogCommandUnion)}

backlogCommandUnion :: CommandUnion WireBacklogCommand
backlogCommandUnion = CommandUnion {commandEncoder = enc, commandDecoders = dec}
  where
    goalField = requiredField "goal" "Goal id"
    trackField = requiredField "track" "Track id"
    cycleField = requiredField "cycle" "Cycle id"
    indexField = requiredField "index" "Track index"
    intervalField = requiredFieldWith "interval" wireIntervalCodec "Cycle interval"
    placementField = requiredField "placement" "Schedule placement"
    dueField = requiredFieldWith "due" wireDateTimeCodec "Due point"
    outcomeField = requiredField "outcome" "Outcome text"
    remarkField = requiredFieldWith "remark" wireCycleRemarkCodec "Cycle remark"
    parentFields = objectCodec :: JSONObjectCodec WireParentEdge
    setGoalFields =
      (,)
        <$> goalField .= fst
        <*> goalPayloadObjectCodec .= snd
    edgeField = requiredField "edge" "Dependency edge"
    setStateFields =
      (,)
        <$> requiredFieldWith "state" goalStatusCodec "New status" .= fst
        <*> goalField .= snd
    addTrackFields =
      (,)
        <$> trackField .= fst
        <*> indexField .= snd
    moveTrackFields = addTrackFields
    setTrackScaleFields =
      (,)
        <$> trackField .= fst
        <*> requiredField "scale" "Track scale" .= snd
    addCycleFields =
      (,,)
        <$> trackField .= (\(trackId, _, _) -> trackId)
        <*> cycleField .= (\(_, cycleId, _) -> cycleId)
        <*> intervalField .= (\(_, _, bounds) -> bounds)
    setCycleIntervalFields =
      (,)
        <$> cycleField .= fst
        <*> intervalField .= snd
    moveCycleFields =
      (,)
        <$> cycleField .= fst
        <*> trackField .= snd
    setDueFields =
      (,)
        <$> goalField .= fst
        <*> dueField .= snd
    setCycleOutcomeFields =
      (,)
        <$> cycleField .= fst
        <*> outcomeField .= snd
    setGoalOutcomeFields =
      (,)
        <$> goalField .= fst
        <*> outcomeField .= snd
    cycleRemarkFields =
      (,)
        <$> cycleField .= fst
        <*> remarkField .= snd
    commandsField =
      requiredFieldWith "commands" (listCodec backlogStepCodec) "Bulk entries"
    enc = \case
      WireSetGoal goalId payload -> ("setGoal", mapToEncoder (goalId, payload) setGoalFields)
      WireRemoveGoal goalId -> ("removeGoal", mapToEncoder goalId goalField)
      WireAddDependencyEdge edge -> ("addDependencyEdge", mapToEncoder edge edgeField)
      WireRemoveDependencyEdge edge -> ("removeDependencyEdge", mapToEncoder edge edgeField)
      WireSetParent edge -> ("setParent", mapToEncoder edge parentFields)
      WireUnsetParent goalId -> ("unsetParent", mapToEncoder goalId goalField)
      WireSetState status goalId -> ("setState", mapToEncoder (status, goalId) setStateFields)
      WireAddTrack trackId index -> ("addTrack", mapToEncoder (trackId, index) addTrackFields)
      WireRemoveTrack trackId -> ("removeTrack", mapToEncoder trackId trackField)
      WireMoveTrack trackId index -> ("moveTrack", mapToEncoder (trackId, index) moveTrackFields)
      WireSetTrackScale trackId scale -> ("setTrackScale", mapToEncoder (trackId, scale) setTrackScaleFields)
      WireUnsetTrackScale trackId -> ("unsetTrackScale", mapToEncoder trackId trackField)
      WireAddCycle trackId cycleId bounds ->
        ("addCycle", mapToEncoder (trackId, cycleId, bounds) addCycleFields)
      WireRemoveCycle cycleId -> ("removeCycle", mapToEncoder cycleId cycleField)
      WireSetCycleInterval cycleId bounds ->
        ("setCycleInterval", mapToEncoder (cycleId, bounds) setCycleIntervalFields)
      WireMoveCycle cycleId trackId -> ("moveCycle", mapToEncoder (cycleId, trackId) moveCycleFields)
      WireSetSchedule placement -> ("setSchedule", mapToEncoder placement placementField)
      WireUnsetSchedule goalId -> ("unsetSchedule", mapToEncoder goalId goalField)
      WireSetDue goalId due -> ("setDue", mapToEncoder (goalId, due) setDueFields)
      WireUnsetDue goalId -> ("unsetDue", mapToEncoder goalId goalField)
      WireSetCycleOutcome cycleId outcome ->
        ("setCycleOutcome", mapToEncoder (cycleId, outcome) setCycleOutcomeFields)
      WireSetGoalOutcome goalId outcome ->
        ("setGoalOutcome", mapToEncoder (goalId, outcome) setGoalOutcomeFields)
      WireAppendCycleRemark cycleId remark ->
        ("appendCycleRemark", mapToEncoder (cycleId, remark) cycleRemarkFields)
      WireRemoveCycleRemark cycleId remark ->
        ("removeCycleRemark", mapToEncoder (cycleId, remark) cycleRemarkFields)
      WireFinishCycle cycleId -> ("finishCycle", mapToEncoder cycleId cycleField)
      WireUnfinishCycle cycleId -> ("unfinishCycle", mapToEncoder cycleId cycleField)
      WireBulk commands -> ("bulk", mapToEncoder commands commandsField)
    dec =
      HashMap.fromList
        [ ("setGoal", ("setGoal", mapToDecoder (uncurry WireSetGoal) setGoalFields)),
          ("removeGoal", ("removeGoal", mapToDecoder WireRemoveGoal goalField)),
          ( "addDependencyEdge",
            ("addDependencyEdge", mapToDecoder WireAddDependencyEdge edgeField)
          ),
          ( "removeDependencyEdge",
            ("removeDependencyEdge", mapToDecoder WireRemoveDependencyEdge edgeField)
          ),
          ("setParent", ("setParent", mapToDecoder WireSetParent parentFields)),
          ("unsetParent", ("unsetParent", mapToDecoder WireUnsetParent goalField)),
          ("setState", ("setState", mapToDecoder (uncurry WireSetState) setStateFields)),
          ("addTrack", ("addTrack", mapToDecoder (uncurry WireAddTrack) addTrackFields)),
          ("removeTrack", ("removeTrack", mapToDecoder WireRemoveTrack trackField)),
          ("moveTrack", ("moveTrack", mapToDecoder (uncurry WireMoveTrack) moveTrackFields)),
          ("setTrackScale", ("setTrackScale", mapToDecoder (uncurry WireSetTrackScale) setTrackScaleFields)),
          ("unsetTrackScale", ("unsetTrackScale", mapToDecoder WireUnsetTrackScale trackField)),
          ("addCycle", ("addCycle", mapToDecoder (\(t, c, i) -> WireAddCycle t c i) addCycleFields)),
          ("removeCycle", ("removeCycle", mapToDecoder WireRemoveCycle cycleField)),
          ( "setCycleInterval",
            ("setCycleInterval", mapToDecoder (uncurry WireSetCycleInterval) setCycleIntervalFields)
          ),
          ("moveCycle", ("moveCycle", mapToDecoder (uncurry WireMoveCycle) moveCycleFields)),
          ("setSchedule", ("setSchedule", mapToDecoder WireSetSchedule placementField)),
          ("unsetSchedule", ("unsetSchedule", mapToDecoder WireUnsetSchedule goalField)),
          ("setDue", ("setDue", mapToDecoder (uncurry WireSetDue) setDueFields)),
          ("unsetDue", ("unsetDue", mapToDecoder WireUnsetDue goalField)),
          ( "setCycleOutcome",
            ("setCycleOutcome", mapToDecoder (uncurry WireSetCycleOutcome) setCycleOutcomeFields)
          ),
          ( "setGoalOutcome",
            ("setGoalOutcome", mapToDecoder (uncurry WireSetGoalOutcome) setGoalOutcomeFields)
          ),
          ( "appendCycleRemark",
            ( "appendCycleRemark",
              mapToDecoder (uncurry WireAppendCycleRemark) cycleRemarkFields
            )
          ),
          ( "removeCycleRemark",
            ( "removeCycleRemark",
              mapToDecoder (uncurry WireRemoveCycleRemark) cycleRemarkFields
            )
          ),
          ("finishCycle", ("finishCycle", mapToDecoder WireFinishCycle cycleField)),
          ("unfinishCycle", ("unfinishCycle", mapToDecoder WireUnfinishCycle cycleField)),
          ("bulk", ("bulk", mapToDecoder WireBulk commandsField))
        ]

parseWireBacklogCommand :: [Key] -> Value -> Parser WireBacklogCommand
parseWireBacklogCommand = parseCommand LiveWire

parseWireBacklogCommandFromLog :: Value -> Parser WireBacklogCommand
parseWireBacklogCommandFromLog = parseCommand LegacyLog []

data CommandSource = LiveWire | LegacyLog

parseCommand :: CommandSource -> [Key] -> Value -> Parser WireBacklogCommand
parseCommand source extra = withObject "BacklogCommand" $ \o -> do
  tag <- o .: "command"
  case tag of
    "addDependencyEdge" ->
      WireAddDependencyEdge <$> parseDependencyPayload source extra o
    "removeDependencyEdge" ->
      WireRemoveDependencyEdge <$> parseDependencyPayload source extra o
    _ -> do
      own <- maybe (fail ("unknown command " <> show tag)) pure (commandKeys tag)
      unexpectedFields (own <> extra) o
      case tag of
        "setGoal" ->
          WireSetGoal
            <$> o .: "goal"
            <*> (GoalPayload <$> o .: "title" <*> o .: "description")
        "removeGoal" -> WireRemoveGoal <$> o .: "goal"
        "setParent" ->
          WireSetParent <$> (WireParentEdge <$> o .: "child" <*> o .: "parent")
        "unsetParent" -> WireUnsetParent <$> o .: "goal"
        "setState" ->
          WireSetState
            <$> ((o .: "state") >>= parseJSONVia goalStatusCodec)
            <*> o .: "goal"
        "addTrack" -> WireAddTrack <$> o .: "track" <*> o .: "index"
        "removeTrack" -> WireRemoveTrack <$> o .: "track"
        "moveTrack" -> WireMoveTrack <$> o .: "track" <*> o .: "index"
        "setTrackScale" -> WireSetTrackScale <$> o .: "track" <*> o .: "scale"
        "unsetTrackScale" -> WireUnsetTrackScale <$> o .: "track"
        "addCycle" ->
          WireAddCycle
            <$> o .: "track"
            <*> o .: "cycle"
            <*> o .: "interval"
        "removeCycle" -> WireRemoveCycle <$> o .: "cycle"
        "setCycleInterval" ->
          WireSetCycleInterval
            <$> o .: "cycle"
            <*> o .: "interval"
        "moveCycle" -> WireMoveCycle <$> o .: "cycle" <*> o .: "track"
        "setSchedule" -> WireSetSchedule <$> o .: "placement"
        "unsetSchedule" -> WireUnsetSchedule <$> o .: "goal"
        "setDue" -> WireSetDue <$> o .: "goal" <*> o .: "due"
        "unsetDue" -> WireUnsetDue <$> o .: "goal"
        "setCycleOutcome" -> WireSetCycleOutcome <$> o .: "cycle" <*> o .: "outcome"
        "setGoalOutcome" -> WireSetGoalOutcome <$> o .: "goal" <*> o .: "outcome"
        "appendCycleRemark" ->
          WireAppendCycleRemark <$> o .: "cycle" <*> o .: "remark"
        "removeCycleRemark" ->
          WireRemoveCycleRemark <$> o .: "cycle" <*> o .: "remark"
        "finishCycle" -> WireFinishCycle <$> o .: "cycle"
        "unfinishCycle" -> WireUnfinishCycle <$> o .: "cycle"
        "bulk" -> do
          entries <- o .: "commands"
          WireBulk <$> traverse (parseWireBacklogCommand []) entries
        _ -> fail ("unknown command " <> show tag)

parseDependencyPayload ::
  CommandSource -> [Key] -> Object -> Parser WireDependencyEdge
parseDependencyPayload source extra o =
  case (KeyMap.member "edge" o, KeyMap.member "blocker" o || KeyMap.member "blocked" o) of
    (True, True) ->
      fail "dependency command cannot mix edge with blocker/blocked"
    (True, False) -> do
      unexpectedFields (["command", "edge"] <> extra) o
      o .: "edge"
    (False, True) -> case source of
      LegacyLog -> do
        unexpectedFields (legacyFlatDependencyKeys <> extra) o
        WireDependencyEdge <$> o .: "blocker" <*> o .: "blocked"
      LiveWire ->
        fail "dependency command requires nested edge"
    (False, False) ->
      fail "dependency command needs edge"
