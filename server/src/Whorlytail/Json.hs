{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Json
  ( encodeGoalId,
    parseGoalId,
    goalDataFields,
    parseGoalData,
    encodeGoalState,
    parseGoalState,
    edgeFields,
    parseDependencyEdge,
    encodeGoals,
    encodeBlocks,
    encodeParents,
    encodeGoalSet,
    BacklogDecodeError (..),
    encodeBacklog,
    decodeBacklog,
    encodeGoalNotFound,
    encodeDependencyCycle,
    encodeUnfinishedChild,
    encodeAccepted,
    encodeOutcome,
  )
where

import Control.Monad (foldM)
import Data.Aeson (Key, KeyValue, Object, Value (..), object, parseJSON, toJSON, withObject, withText, (.:), (.=))
import Data.Aeson.Types (Parser, explicitParseField, parseEither)
import Data.Bifunctor (first)
import Data.Functor ((<&>))
import Data.Map.Strict (Map)
import Data.Map.Strict qualified as Map
import Data.Set (Set)
import Data.Set qualified as Set
import Whorlytail.Backlog

encodeGoalId :: GoalId -> Value
encodeGoalId (Uid uuid) = toJSON uuid

parseGoalId :: Value -> Parser GoalId
parseGoalId = fmap Uid . parseJSON

goalDataFields :: (KeyValue e kv) => GoalPayload -> [kv]
goalDataFields goalData = ["title" .= title goalData, "description" .= description goalData]

parseGoalData :: Object -> Parser GoalPayload
parseGoalData fields = GoalPayload <$> fields .: "title" <*> fields .: "description"

encodeGoalState :: GoalStatus -> Value
encodeGoalState NeedsAction = "needsAction"
encodeGoalState InProgress = "inProgress"
encodeGoalState Completed = "completed"
encodeGoalState Cancelled = "cancelled"

parseGoalState :: Value -> Parser GoalStatus
parseGoalState = withText "GoalStatus" $ \case
  "needsAction" -> pure NeedsAction
  "inProgress" -> pure InProgress
  "completed" -> pure Completed
  "cancelled" -> pure Cancelled
  unknown -> fail ("unknown goal state " <> show unknown)

parseDependencyEdge :: Key -> Key -> Object -> Parser DependencyEdge
parseDependencyEdge fromKey toKey fields =
  Blocks
    <$> explicitParseField parseGoalId fields fromKey
    <*> explicitParseField parseGoalId fields toKey

edgeFields :: (KeyValue e kv) => Key -> Key -> DependencyEdge -> [kv]
edgeFields fromKey toKey (from `Blocks` to) = [fromKey .= encodeGoalId from, toKey .= encodeGoalId to]

encodeEdge :: DependencyEdge -> Value
encodeEdge = object . edgeFields "blocker" "blocked"

encodeGoals :: Map GoalId (GoalPayload, GoalStatus) -> Value
encodeGoals goalMap =
  toJSON
    [ object
        ( ["goal" .= encodeGoalId goalId, "state" .= encodeGoalState goalState]
            <> goalDataFields goalData
        )
    | (goalId, (goalData, goalState)) <- Map.toList goalMap
    ]

encodeBlocks :: Map GoalId (Set GoalId) -> Value
encodeBlocks blockMap =
  toJSON
    [ encodeEdge (blocker `Blocks` blocked)
    | (blocker, blockedSet) <- Map.toList blockMap,
      blocked <- Set.toList blockedSet
    ]

encodeParents :: Map GoalId GoalId -> Value
encodeParents parentMap =
  toJSON
    [ object ["child" .= encodeGoalId child, "parent" .= encodeGoalId parent]
    | (child, parent) <- Map.toList parentMap
    ]

encodeGoalSet :: Set GoalId -> Value
encodeGoalSet = toJSON . map encodeGoalId . Set.toList

data BacklogDecodeError
  = MalformedBacklog String
  | InvalidBacklog InvalidBacklogError
  deriving (Eq, Show)

encodeBacklog :: Backlog -> Value
encodeBacklog backlog =
  object
    [ "goals" .= encodeGoals (goals backlog),
      "blocks" .= encodeBlocks (blocks backlog),
      "parents" .= encodeParents (parents backlog)
    ]

decodeBacklog :: Value -> Either BacklogDecodeError Backlog
decodeBacklog value = do
  (goalMap, blockMap, parentMap) <- first MalformedBacklog (parseEither parseParts value)
  first InvalidBacklog (fromParts goalMap blockMap parentMap)

parseParts :: Value -> Parser (Map GoalId (GoalPayload, GoalStatus), Map GoalId (Set GoalId), Map GoalId GoalId)
parseParts = withObject "Backlog" $ \fields ->
  (,,)
    <$> (fields .: "goals" >>= mapM parseGoalEntry >>= uniqueByKey "goal")
    <*> (fields .: "blocks" >>= mapM (withObject "Block" (parseDependencyEdge "blocker" "blocked")) <&> blockMap)
    <*> (fields .: "parents" >>= mapM (withObject "Parent" (parseDependencyEdge "child" "parent")) >>= uniqueByKey "child" . map edgeEnds)
  where
    blockMap edges = Map.fromListWith Set.union [(from, Set.singleton to) | from `Blocks` to <- edges]
    edgeEnds (from `Blocks` to) = (from, to)

parseGoalEntry :: Value -> Parser (GoalId, (GoalPayload, GoalStatus))
parseGoalEntry = withObject "Goal" $ \fields ->
  (\goalId goalData goalState -> (goalId, (goalData, goalState)))
    <$> explicitParseField parseGoalId fields "goal"
    <*> parseGoalData fields
    <*> explicitParseField parseGoalState fields "state"

uniqueByKey :: String -> [(GoalId, v)] -> Parser (Map GoalId v)
uniqueByKey name = foldM insertNew Map.empty
  where
    insertNew acc (key, v)
      | Map.member key acc = fail ("duplicate " <> name <> " " <> show key)
      | otherwise = pure (Map.insert key v acc)

encodeGoalNotFound :: GoalNotFoundError -> Value
encodeGoalNotFound (GoalNotFound goalId) = object ["goalNotFound" .= encodeGoalId goalId]

encodeDependencyCycle :: DependencyCycleError -> Value
encodeDependencyCycle (DependencyCycle edges) = object ["dependencyCycle" .= map encodeEdge edges]

encodeUnfinishedChild :: FinishedParentWithUnfinishedChildError -> Value
encodeUnfinishedChild (UnfinishedChild edge) = object ["unfinishedChild" .= encodeEdge edge]

encodeAccepted :: () -> Value
encodeAccepted () = object ["accepted" .= Null]

encodeOutcome :: (rejection -> Value) -> (a -> Value) -> Either rejection a -> Value
encodeOutcome encodeRejection _ (Left rejection) = object ["rejected" .= encodeRejection rejection]
encodeOutcome _ encodeResult (Right result) = encodeResult result
