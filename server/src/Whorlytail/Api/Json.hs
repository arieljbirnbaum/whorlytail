{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Json
  ( encodeGoalId,
    parseGoalId,
    parseGoalData,
    encodeGoalState,
    parseGoalState,
    parseDependencyEdge,
    encodeGoals,
    encodeBlocks,
    encodeParents,
    encodeGoalSet,
    encodeGoalNotFound,
    encodeDependencyCycle,
    encodeUnfinishedChild,
    encodeAccepted,
    encodeOutcome,
  )
where

import Data.Aeson (Key, Object, Value (..), object, parseJSON, toJSON, withText, (.:), (.=))
import Data.Aeson.Types (Parser, explicitParseField)
import Data.Map.Strict (Map)
import Data.Map.Strict qualified as Map
import Data.Set (Set)
import Data.Set qualified as Set
import Whorlytail.Plan

encodeGoalId :: GoalId -> Value
encodeGoalId (Uid uuid) = toJSON uuid

parseGoalId :: Value -> Parser GoalId
parseGoalId = fmap Uid . parseJSON

parseGoalData :: Object -> Parser GoalData
parseGoalData fields = GoalData <$> fields .: "title" <*> fields .: "description"

encodeGoalState :: GoalState -> Value
encodeGoalState NeedsAction = "needsAction"
encodeGoalState InProgress = "inProgress"
encodeGoalState Completed = "completed"
encodeGoalState Cancelled = "cancelled"

parseGoalState :: Value -> Parser GoalState
parseGoalState = withText "GoalState" $ \case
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

encodeEdge :: DependencyEdge -> Value
encodeEdge (blocker `Blocks` blocked) =
  object ["blocker" .= encodeGoalId blocker, "blocked" .= encodeGoalId blocked]

encodeGoals :: Map GoalId (GoalData, GoalState) -> Value
encodeGoals goalMap =
  toJSON
    [ object
        [ "goal" .= encodeGoalId goalId,
          "title" .= title goalData,
          "description" .= description goalData,
          "state" .= encodeGoalState goalState
        ]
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
