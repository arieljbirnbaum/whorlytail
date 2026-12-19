{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Json
  ( GoalIds (..),
    PlanIds (..),
    NotACanonicalUuid (..),
    plainGoalIds,
    plainPlanIds,
    canonicalUuid,
    IdParser,
    DecodeError (..),
    decodeWith,
    goalIdField,
    goalPayloadFields,
    parseGoalPayload,
    encodeGoalStatus,
    parseGoalStatus,
    edgeFields,
    parseDependencyEdge,
    encodeEdge,
    parseStoredEdge,
    encodeGoals,
    encodeBlocks,
    encodeParents,
    encodeTracks,
    encodeSchedule,
    encodeDues,
    BacklogDecodeError (..),
    PlanDecodeError (..),
    encodeBacklog,
    decodeBacklog,
    encodePlan,
    decodePlan,
    encodeGoalNotFound,
    encodeDependencyCycle,
    encodeInvalidBacklog,
    encodeAccepted,
    encodeOutcome,
    unexpectedFields,
  )
where

import Autodocodec (parseJSONVia, toJSONVia, toJSONViaCodec)
import Control.Monad (foldM)
import Control.Monad.Trans.Class (lift)
import Control.Monad.Trans.Except (ExceptT, except, runExceptT)
import Data.Aeson (FromJSON (parseJSON), Key, KeyValue, Object, Value (..), object, (.:), (.=))
import Data.Aeson.Types (Parser, parseEither)
import Data.Bifunctor (first)
import Data.List (sortOn)
import Data.Map.Strict (Map)
import Data.Map.Strict qualified as Map
import Data.Set (Set)
import Data.Set qualified as Set
import Data.Text (Text)
import Data.Time (UTCTime)
import Data.UUID.Types (UUID)
import Data.UUID.Types qualified as UUID
import Whorlytail.Backlog
import Whorlytail.Plan
  ( CycleAlreadyExistsError (..),
    CycleId,
    CycleInterval (..),
    CycleIntervalInvalidError (..),
    CycleOverlapError (..),
    CycleRemark (..),
    CycleReview (..),
    Plan (..),
    TrackId,
    TrackNotFoundError (..),
    addCycle,
    appendCycleRemark,
    cycleReviewMap,
    cyclesOnTrack,
    dueMap,
    emptyPlan,
    finishCycle,
    goalOutcomeMap,
    planBacklog,
    scheduleMap,
    setCycleOutcome,
    setGoalOutcome,
    trackOrder,
    tracks,
  )
import Whorlytail.Time (Zoned (..), resolve)
import Whorlytail.Time.Zone (UnknownZone (..))
import Whorlytail.Wire (parseJSONClosedViaCodec, unexpectedFields)
import Whorlytail.Wire.Accepted (encodeWireAccepted, encodeWireRejected)
import Whorlytail.Wire.Backlog
  ( WireBacklog (..),
    WireDependencyEdge (..),
    WireGoal (..),
    WireParentEdge (..),
    dependencyEdgeKeys,
    goalStatusCodec,
    parentEdgeKeys,
  )
import Whorlytail.Wire.Plan
  ( WireCycleRemark (..),
    WireCycleReview (..),
    WireCycleRow (..),
    WireDueRow (..),
    WireGoalOutcome (..),
    WireInterval (..),
    WirePlacement (..),
    WirePlanSnapshot (..),
    WireTrackRow (..),
    parseStoredPlanSnapshot,
  )
import Whorlytail.Wire.Time (encodeDateTime, resolveWireDateTime)

data GoalIds e = GoalIds
  { renderGoalId :: GoalId -> Text,
    resolveGoalId :: Text -> Either e GoalId
  }

data PlanIds e = PlanIds
  { planGoalIds :: GoalIds e,
    renderTrackId :: TrackId -> Text,
    resolveTrackId :: Text -> Either e TrackId,
    renderCycleId :: CycleId -> Text,
    resolveCycleId :: Text -> Either e CycleId
  }

newtype NotACanonicalUuid = NotACanonicalUuid Text
  deriving (Eq, Show)

plainGoalIds :: GoalIds NotACanonicalUuid
plainGoalIds =
  GoalIds
    { renderGoalId = \(Uid uuid) -> UUID.toText uuid,
      resolveGoalId = fmap Uid . canonicalUuid
    }

plainPlanIds :: PlanIds NotACanonicalUuid
plainPlanIds =
  PlanIds
    { planGoalIds = plainGoalIds,
      renderTrackId = \(Uid uuid) -> UUID.toText uuid,
      resolveTrackId = fmap Uid . canonicalUuid,
      renderCycleId = \(Uid uuid) -> UUID.toText uuid,
      resolveCycleId = fmap Uid . canonicalUuid
    }

-- Only the lowercase hyphenated form, so each id has exactly one spelling
canonicalUuid :: Text -> Either NotACanonicalUuid UUID
canonicalUuid text = case UUID.fromText text of
  Just uuid | UUID.toText uuid == text -> Right uuid
  _ -> Left (NotACanonicalUuid text)

type IdParser e = ExceptT e Parser

data DecodeError e
  = MalformedJson String
  | BadId e
  deriving (Eq, Show)

decodeWith :: (a -> IdParser e b) -> a -> Either (DecodeError e) b
decodeWith parser input = case parseEither (runExceptT . parser) input of
  Left message -> Left (MalformedJson message)
  Right (Left err) -> Left (BadId err)
  Right (Right result) -> Right result

goalIdField :: GoalIds e -> Object -> Key -> IdParser e GoalId
goalIdField ids fields key = lift (fields .: key) >>= except . resolveGoalId ids

goalPayloadFields :: (KeyValue e kv) => GoalPayload -> [kv]
goalPayloadFields payload = ["title" .= title payload, "description" .= description payload]

parseGoalPayload :: Object -> Parser GoalPayload
parseGoalPayload fields = GoalPayload <$> fields .: "title" <*> fields .: "description"

encodeGoalStatus :: GoalStatus -> Value
encodeGoalStatus = toJSONVia goalStatusCodec

parseGoalStatus :: Value -> Parser GoalStatus
parseGoalStatus = parseJSONVia goalStatusCodec

parseDependencyEdge :: GoalIds e -> Key -> Key -> Object -> IdParser e DependencyEdge
parseDependencyEdge ids fromKey toKey fields =
  Blocks <$> goalIdField ids fields fromKey <*> goalIdField ids fields toKey

edgeFields :: (KeyValue e kv) => GoalIds x -> Key -> Key -> DependencyEdge -> [kv]
edgeFields ids fromKey toKey (from `Blocks` to) = [fromKey .= renderGoalId ids from, toKey .= renderGoalId ids to]

encodeEdge :: GoalIds e -> DependencyEdge -> Value
encodeEdge ids (from `Blocks` to) =
  toJSONViaCodec
    WireDependencyEdge
      { wireBlocker = renderGoalId ids from,
        wireBlocked = renderGoalId ids to
      }

encodeGoals :: GoalIds e -> Map GoalId (GoalPayload, GoalStatus) -> Value
encodeGoals ids goalMap =
  toJSONViaCodec
    [ WireGoal
        { wireGoal = renderGoalId ids goalId,
          wireGoalPayload = payload,
          wireGoalState = status
        }
    | (goalId, (payload, status)) <- Map.toList goalMap
    ]

encodeBlocks :: GoalIds e -> Map GoalId (Set GoalId) -> Value
encodeBlocks ids blockMap =
  toJSONViaCodec
    [ WireDependencyEdge
        { wireBlocker = renderGoalId ids blocker,
          wireBlocked = renderGoalId ids blocked
        }
    | (blocker, blockedSet) <- Map.toList blockMap,
      blocked <- Set.toList blockedSet
    ]

encodeParents :: GoalIds e -> Map GoalId GoalId -> Value
encodeParents ids parentMap =
  toJSONViaCodec
    [ WireParentEdge
        { wireChild = renderGoalId ids child,
          wireParent = renderGoalId ids parent
        }
    | (child, parent) <- Map.toList parentMap
    ]

data BacklogDecodeError e
  = UndecodableBacklog (DecodeError e)
  | InvalidBacklog InvalidBacklogError
  deriving (Eq, Show)

encodeBacklog :: GoalIds e -> Backlog -> Value
encodeBacklog ids backlog =
  toJSONViaCodec
    WireBacklog
      { wireGoals =
          [ WireGoal
              { wireGoal = renderGoalId ids goalId,
                wireGoalPayload = payload,
                wireGoalState = status
              }
          | (goalId, (payload, status)) <- Map.toList (goals backlog)
          ],
        wireBlocks =
          [ WireDependencyEdge
              { wireBlocker = renderGoalId ids blocker,
                wireBlocked = renderGoalId ids blocked
              }
          | (blocker, blockedSet) <- Map.toList (blocks backlog),
            blocked <- Set.toList blockedSet
          ],
        wireParents =
          [ WireParentEdge
              { wireChild = renderGoalId ids child,
                wireParent = renderGoalId ids parent
              }
          | (child, parent) <- Map.toList (parents backlog)
          ]
      }

decodeBacklog :: GoalIds e -> Value -> Either (BacklogDecodeError e) Backlog
decodeBacklog ids value = do
  (goalMap, blockMap, parentMap) <- first UndecodableBacklog (decodeWith (parseParts ids) value)
  first InvalidBacklog (fromParts goalMap blockMap parentMap)

parseParts :: GoalIds e -> Value -> IdParser e (Map GoalId (GoalPayload, GoalStatus), Map GoalId (Set GoalId), Map GoalId GoalId)
parseParts ids value = do
  wire <- lift (parseJSON value)
  goalEntries <- traverse (resolveWireGoal ids) (wireGoals wire)
  blockEdges <- traverse (resolveWireDependencyEdge ids) (wireBlocks wire)
  parentEdges <- traverse (resolveWireParentEdge ids) (wireParents wire)
  (,,)
    <$> uniqueByKey "goal" goalEntries
    <*> pure (Map.fromListWith Set.union [(from, Set.singleton to) | from `Blocks` to <- blockEdges])
    <*> uniqueByKey "child" [(child, parent) | child `Blocks` parent <- parentEdges]

parseStoredEdge :: GoalIds e -> String -> Key -> Key -> Value -> IdParser e DependencyEdge
parseStoredEdge ids _name from to value
  | from == "blocker" && to == "blocked" = do
      wire <- lift (parseJSONClosedViaCodec dependencyEdgeKeys value)
      resolveWireDependencyEdge ids wire
  | from == "child" && to == "parent" = do
      wire <- lift (parseJSONClosedViaCodec parentEdgeKeys value)
      resolveWireParentEdge ids wire
  | otherwise = do
      fields <- lift (objectOf "Edge" value)
      lift (unexpectedFields [from, to] fields)
      parseDependencyEdge ids from to fields

resolveWireGoal :: GoalIds e -> WireGoal -> IdParser e (GoalId, (GoalPayload, GoalStatus))
resolveWireGoal ids wire = do
  goalId <- except (resolveGoalId ids (wireGoal wire))
  pure (goalId, (wireGoalPayload wire, wireGoalState wire))

resolveWireDependencyEdge :: GoalIds e -> WireDependencyEdge -> IdParser e DependencyEdge
resolveWireDependencyEdge ids wire =
  Blocks
    <$> except (resolveGoalId ids (wireBlocker wire))
    <*> except (resolveGoalId ids (wireBlocked wire))

resolveWireParentEdge :: GoalIds e -> WireParentEdge -> IdParser e DependencyEdge
resolveWireParentEdge ids wire =
  Blocks
    <$> except (resolveGoalId ids (wireChild wire))
    <*> except (resolveGoalId ids (wireParent wire))

objectOf :: String -> Value -> Parser Object
objectOf _ (Object fields) = pure fields
objectOf name _ = fail ("expected an object for " <> name)

uniqueByKey :: String -> [(GoalId, v)] -> IdParser e (Map GoalId v)
uniqueByKey name = foldM insertNew Map.empty
  where
    insertNew acc (key, v)
      | Map.member key acc = lift (fail ("duplicate " <> name <> " " <> show key))
      | otherwise = pure (Map.insert key v acc)

encodeGoalNotFound :: GoalIds e -> GoalNotFoundError -> Value
encodeGoalNotFound ids (GoalNotFound goalId) = object ["goalNotFound" .= renderGoalId ids goalId]

encodeDependencyCycle :: GoalIds e -> DependencyCycleError -> Value
encodeDependencyCycle ids (DependencyCycle edges) = object ["dependencyCycle" .= map (encodeEdge ids) edges]

encodeInvalidBacklog :: GoalIds e -> InvalidBacklogError -> Value
encodeInvalidBacklog ids err = case err of
  UnknownGoalInBlocks (GoalNotFound goalId) -> object ["unknownGoal" .= renderGoalId ids goalId]
  EmptyBlockSet goalId -> object ["emptyBlockSet" .= renderGoalId ids goalId]
  ParentWithoutBlock edge -> object ["parentWithoutBlock" .= object (edgeFields ids "child" "parent" edge)]
  CyclicBlocks found -> encodeDependencyCycle ids found

encodeAccepted :: () -> Value
encodeAccepted () = encodeWireAccepted

encodeOutcome :: (rejection -> Value) -> (a -> Value) -> Either rejection a -> Value
encodeOutcome encodeRejection _ (Left rejection) = encodeWireRejected (encodeRejection rejection)
encodeOutcome _ encodeResult (Right result) = encodeResult result

encodeTracks :: PlanIds e -> Plan -> Value
encodeTracks ids plan =
  toJSONViaCodec
    [ WireTrackRow
        { wireTrackId = renderTrackId ids trackId,
          wireTrackCycles =
            [ WireCycleRow
                { wireCycleId = renderCycleId ids cycleId,
                  wireCycleInterval = encodeInterval interval
                }
            | (cycleId, interval) <- orderedCycles plan trackId
            ]
        }
    | trackId <- tracks plan
    ]

orderedCycles :: Plan -> TrackId -> [(CycleId, CycleInterval)]
orderedCycles plan trackId =
  sortOn (resolvedStart . snd) (cyclesOnTrack plan trackId)

resolvedStart :: CycleInterval -> UTCTime
resolvedStart interval = zonedInstant (resolve (startTime interval))

encodeInterval :: CycleInterval -> WireInterval
encodeInterval (CycleInterval start end) =
  WireInterval (encodeDateTime start) (encodeDateTime end)

encodeSchedule :: PlanIds e -> Plan -> Value
encodeSchedule ids plan =
  toJSONViaCodec
    [ WirePlacement
        { wirePlacementGoal = renderGoalId (planGoalIds ids) goalId,
          wirePlacementCycle = renderCycleId ids cycleId
        }
    | (goalId, cycleId) <- Map.toList (scheduleMap plan)
    ]

encodeDues :: PlanIds e -> Plan -> Value
encodeDues ids plan =
  toJSONViaCodec
    [ WireDueRow
        { wireDueGoal = renderGoalId (planGoalIds ids) goalId,
          wireDueAt = encodeDateTime due
        }
    | (goalId, due) <- Map.toList (dueMap plan)
    ]

data PlanDecodeError e
  = UndecodablePlan (DecodeError e)
  | InvalidPlanBacklog InvalidBacklogError
  | InvalidPlanZone UnknownZone
  | DuplicateTrack TrackId
  | DuplicateCycle CycleId
  | UnknownTrackInCycle TrackId
  | InvalidPlanCycleBounds CycleId
  | InvalidPlanCycleOverlap TrackId CycleId CycleId
  | UnknownCycleInReview CycleId
  | UnknownGoalInOutcome GoalId
  deriving (Eq, Show)

encodePlan :: PlanIds e -> Plan -> Value
encodePlan ids plan =
  toJSONViaCodec
    WirePlanSnapshot
      { wireSnapshotGoals =
          [ WireGoal
              { wireGoal = renderGoalId (planGoalIds ids) goalId,
                wireGoalPayload = payload,
                wireGoalState = status
              }
          | (goalId, (payload, status)) <- Map.toList (goals (planBacklog plan))
          ],
        wireSnapshotBlocks =
          [ WireDependencyEdge
              { wireBlocker = renderGoalId (planGoalIds ids) blocker,
                wireBlocked = renderGoalId (planGoalIds ids) blocked
              }
          | (blocker, blockedSet) <- Map.toList (blocks (planBacklog plan)),
            blocked <- Set.toList blockedSet
          ],
        wireSnapshotParents =
          [ WireParentEdge
              { wireChild = renderGoalId (planGoalIds ids) child,
                wireParent = renderGoalId (planGoalIds ids) parent
              }
          | (child, parent) <- Map.toList (parents (planBacklog plan))
          ],
        wireSnapshotTracks =
          [ WireTrackRow
              { wireTrackId = renderTrackId ids trackId,
                wireTrackCycles =
                  [ WireCycleRow
                      { wireCycleId = renderCycleId ids cycleId,
                        wireCycleInterval = encodeInterval interval
                      }
                  | -- Snapshot order is plan insertion order so overlap witnesses
                    -- survive reload. Tracks query responses still sort by start.
                    (cycleId, interval) <- cyclesOnTrack plan trackId
                  ]
              }
          | trackId <- tracks plan
          ],
        wireSnapshotSchedule =
          [ WirePlacement
              { wirePlacementGoal = renderGoalId (planGoalIds ids) goalId,
                wirePlacementCycle = renderCycleId ids cycleId
              }
          | (goalId, cycleId) <- Map.toList (scheduleMap plan)
          ],
        wireSnapshotDues =
          [ WireDueRow
              { wireDueGoal = renderGoalId (planGoalIds ids) goalId,
                wireDueAt = encodeDateTime due
              }
          | (goalId, due) <- Map.toList (dueMap plan)
          ],
        wireSnapshotCycleReviews =
          [ WireCycleReview
              { wireReviewCycle = renderCycleId ids cycleId,
                wireReviewOutcome = cycleOutcome review,
                wireReviewRemarks =
                  [ WireCycleRemark
                      { wireRemarkAtMs = remarkAtMs remark,
                        wireRemarkText = remarkText remark
                      }
                  | remark <- cycleRemarks review
                  ],
                wireReviewFinished = cycleFinished review
              }
          | (cycleId, review) <- Map.toList (cycleReviewMap plan)
          ],
        wireSnapshotGoalOutcomes =
          [ WireGoalOutcome
              { wireOutcomeGoal = renderGoalId (planGoalIds ids) goalId,
                wireOutcomeText = outcome
              }
          | (goalId, outcome) <- Map.toList (goalOutcomeMap plan)
          ]
      }

decodePlan :: PlanIds e -> Value -> Either (PlanDecodeError e) Plan
decodePlan ids value = do
  wire <- first UndecodablePlan (decodeWith (lift . parseStoredPlanSnapshot) value)
  backlog <-
    first mapBacklogError $
      decodeBacklog (planGoalIds ids) $
        toJSONViaCodec
          WireBacklog
            { wireGoals = wireSnapshotGoals wire,
              wireBlocks = wireSnapshotBlocks wire,
              wireParents = wireSnapshotParents wire
            }
  withTracks <-
    foldM (addTrackRow ids) (emptyPlan {planBacklog = backlog}) (wireSnapshotTracks wire)
  withSchedule <- foldM (addScheduleRow ids) withTracks (wireSnapshotSchedule wire)
  withDues <- foldM (addDueRow ids) withSchedule (wireSnapshotDues wire)
  withReviews <- foldM (addCycleReviewRow ids) withDues (wireSnapshotCycleReviews wire)
  foldM (addGoalOutcomeRow ids) withReviews (wireSnapshotGoalOutcomes wire)
  where
    mapBacklogError (UndecodableBacklog err) = UndecodablePlan err
    mapBacklogError (InvalidBacklog err) = InvalidPlanBacklog err

addTrackRow :: PlanIds e -> Plan -> WireTrackRow -> Either (PlanDecodeError e) Plan
addTrackRow ids plan row = do
  trackId <- first UndecodablePlan (decodeWith (except . resolveTrackId ids) (wireTrackId row))
  if trackId `elem` trackOrder plan
    then Left (DuplicateTrack trackId)
    else do
      withTrack <-
        pure
          plan
            { trackOrder = trackOrder plan ++ [trackId]
            }
      foldM (addCycleRow ids trackId) withTrack (wireTrackCycles row)

addCycleRow ::
  PlanIds e ->
  TrackId ->
  Plan ->
  WireCycleRow ->
  Either (PlanDecodeError e) Plan
addCycleRow ids trackId plan row = do
  cycleId <- first UndecodablePlan (decodeWith (except . resolveCycleId ids) (wireCycleId row))
  interval <- decodeInterval (wireCycleInterval row)
  case addCycle trackId cycleId interval plan of
    Right plan' -> Right plan'
    Left (Left (TrackNotFound missing)) -> Left (UnknownTrackInCycle missing)
    Left (Right (Left (CycleIntervalInvalid _))) -> Left (InvalidPlanCycleBounds cycleId)
    Left (Right (Right (Left (CycleAlreadyExists existing)))) -> Left (DuplicateCycle existing)
    Left (Right (Right (Right (CycleOverlap track (existing, _) (attempted, _))))) ->
      Left (InvalidPlanCycleOverlap track existing attempted)

addScheduleRow :: PlanIds e -> Plan -> WirePlacement -> Either (PlanDecodeError e) Plan
addScheduleRow ids plan placement = do
  goalId <-
    first UndecodablePlan (decodeWith (except . resolveGoalId (planGoalIds ids)) (wirePlacementGoal placement))
  cycleId <-
    first UndecodablePlan (decodeWith (except . resolveCycleId ids) (wirePlacementCycle placement))
  pure plan {scheduleMap = Map.insert goalId cycleId (scheduleMap plan)}

addDueRow :: PlanIds e -> Plan -> WireDueRow -> Either (PlanDecodeError e) Plan
addDueRow ids plan row = do
  goalId <-
    first UndecodablePlan (decodeWith (except . resolveGoalId (planGoalIds ids)) (wireDueGoal row))
  due <- first InvalidPlanZone (resolveWireDateTime (wireDueAt row))
  pure plan {dueMap = Map.insert goalId due (dueMap plan)}

addCycleReviewRow ::
  PlanIds e ->
  Plan ->
  WireCycleReview ->
  Either (PlanDecodeError e) Plan
addCycleReviewRow ids plan row = do
  cycleId <-
    first UndecodablePlan (decodeWith (except . resolveCycleId ids) (wireReviewCycle row))
  withOutcome <-
    either (const (Left (UnknownCycleInReview cycleId))) Right $
      setCycleOutcome cycleId (wireReviewOutcome row) plan
  withRemarks <-
    foldM (appendDecodedRemark cycleId) withOutcome (wireReviewRemarks row)
  if wireReviewFinished row
    then
      either (const (Left (UnknownCycleInReview cycleId))) Right $
        finishCycle cycleId withRemarks
    else pure withRemarks

appendDecodedRemark ::
  CycleId ->
  Plan ->
  WireCycleRemark ->
  Either (PlanDecodeError e) Plan
appendDecodedRemark cycleId plan remark =
  either (const (Left (UnknownCycleInReview cycleId))) Right $
    appendCycleRemark
      cycleId
      CycleRemark
        { remarkAtMs = wireRemarkAtMs remark,
          remarkText = wireRemarkText remark
        }
      plan

addGoalOutcomeRow ::
  PlanIds e ->
  Plan ->
  WireGoalOutcome ->
  Either (PlanDecodeError e) Plan
addGoalOutcomeRow ids plan row = do
  goalId <-
    first UndecodablePlan (decodeWith (except . resolveGoalId (planGoalIds ids)) (wireOutcomeGoal row))
  either (const (Left (UnknownGoalInOutcome goalId))) Right $
    setGoalOutcome goalId (wireOutcomeText row) plan

decodeInterval :: WireInterval -> Either (PlanDecodeError e) CycleInterval
decodeInterval (WireInterval start end) = do
  startTime <- first InvalidPlanZone (resolveWireDateTime start)
  endTime <- first InvalidPlanZone (resolveWireDateTime end)
  pure (CycleInterval startTime endTime)
