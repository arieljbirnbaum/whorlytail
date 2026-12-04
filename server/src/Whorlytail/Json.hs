{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Json
  ( GoalIds (..),
    NotACanonicalUuid (..),
    plainGoalIds,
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
    encodeGoals,
    encodeBlocks,
    encodeParents,
    BacklogDecodeError (..),
    encodeBacklog,
    decodeBacklog,
    encodeGoalNotFound,
    encodeDependencyCycle,
    encodeInvalidBacklog,
    encodeAccepted,
    encodeOutcome,
    unexpectedFields,
  )
where

import Control.Monad (foldM)
import Control.Monad.Trans.Class (lift)
import Control.Monad.Trans.Except (ExceptT, except, runExceptT)
import Data.Aeson (Key, KeyValue, Object, Value (..), object, toJSON, withText, (.:), (.=))
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (Parser, explicitParseField, parseEither)
import Data.Bifunctor (first)
import Data.Map.Strict (Map)
import Data.Map.Strict qualified as Map
import Data.Set (Set)
import Data.Set qualified as Set
import Data.Text (Text)
import Data.UUID.Types (UUID)
import Data.UUID.Types qualified as UUID
import Whorlytail.Backlog

data GoalIds e = GoalIds
  { renderGoalId :: GoalId -> Text,
    resolveGoalId :: Text -> Either e GoalId
  }

newtype NotACanonicalUuid = NotACanonicalUuid Text
  deriving (Eq, Show)

plainGoalIds :: GoalIds NotACanonicalUuid
plainGoalIds =
  GoalIds
    { renderGoalId = \(Uid uuid) -> UUID.toText uuid,
      resolveGoalId = fmap Uid . canonicalUuid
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

-- A present field outside this list is a malformed request. Absence is left to the field parsers.
unexpectedFields :: [Key] -> Object -> Parser ()
unexpectedFields allowed fields = case filter (`notElem` allowed) (KeyMap.keys fields) of
  [] -> pure ()
  unexpected -> fail ("unexpected fields " <> show unexpected)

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
encodeGoalStatus NeedsAction = "needsAction"
encodeGoalStatus InProgress = "inProgress"
encodeGoalStatus Completed = "completed"
encodeGoalStatus Cancelled = "cancelled"

parseGoalStatus :: Value -> Parser GoalStatus
parseGoalStatus = withText "GoalStatus" $ \case
  "needsAction" -> pure NeedsAction
  "inProgress" -> pure InProgress
  "completed" -> pure Completed
  "cancelled" -> pure Cancelled
  unknown -> fail ("unknown goal status " <> show unknown)

parseDependencyEdge :: GoalIds e -> Key -> Key -> Object -> IdParser e DependencyEdge
parseDependencyEdge ids fromKey toKey fields =
  Blocks <$> goalIdField ids fields fromKey <*> goalIdField ids fields toKey

edgeFields :: (KeyValue e kv) => GoalIds x -> Key -> Key -> DependencyEdge -> [kv]
edgeFields ids fromKey toKey (from `Blocks` to) = [fromKey .= renderGoalId ids from, toKey .= renderGoalId ids to]

encodeEdge :: GoalIds e -> DependencyEdge -> Value
encodeEdge ids = object . edgeFields ids "blocker" "blocked"

encodeGoals :: GoalIds e -> Map GoalId (GoalPayload, GoalStatus) -> Value
encodeGoals ids goalMap =
  toJSON
    [ object
        ( ["goal" .= renderGoalId ids goalId, "state" .= encodeGoalStatus status]
            <> goalPayloadFields payload
        )
    | (goalId, (payload, status)) <- Map.toList goalMap
    ]

encodeBlocks :: GoalIds e -> Map GoalId (Set GoalId) -> Value
encodeBlocks ids blockMap =
  toJSON
    [ encodeEdge ids (blocker `Blocks` blocked)
    | (blocker, blockedSet) <- Map.toList blockMap,
      blocked <- Set.toList blockedSet
    ]

encodeParents :: GoalIds e -> Map GoalId GoalId -> Value
encodeParents ids parentMap =
  toJSON
    [ object ["child" .= renderGoalId ids child, "parent" .= renderGoalId ids parent]
    | (child, parent) <- Map.toList parentMap
    ]

data BacklogDecodeError e
  = UndecodableBacklog (DecodeError e)
  | InvalidBacklog InvalidBacklogError
  deriving (Eq, Show)

encodeBacklog :: GoalIds e -> Backlog -> Value
encodeBacklog ids backlog =
  object
    [ "goals" .= encodeGoals ids (goals backlog),
      "blocks" .= encodeBlocks ids (blocks backlog),
      "parents" .= encodeParents ids (parents backlog)
    ]

decodeBacklog :: GoalIds e -> Value -> Either (BacklogDecodeError e) Backlog
decodeBacklog ids value = do
  (goalMap, blockMap, parentMap) <- first UndecodableBacklog (decodeWith (parseParts ids) value)
  first InvalidBacklog (fromParts goalMap blockMap parentMap)

parseParts :: GoalIds e -> Value -> IdParser e (Map GoalId (GoalPayload, GoalStatus), Map GoalId (Set GoalId), Map GoalId GoalId)
parseParts ids value = do
  fields <- lift (objectOf "Backlog" value)
  lift (unexpectedFields ["goals", "blocks", "parents"] fields)
  goalEntries <- lift (fields .: "goals") >>= mapM (parseGoalEntry ids)
  blockEdges <- lift (fields .: "blocks") >>= mapM (parseStoredEdge ids "Block" "blocker" "blocked")
  parentEdges <- lift (fields .: "parents") >>= mapM (parseStoredEdge ids "Parent" "child" "parent")
  (,,)
    <$> uniqueByKey "goal" goalEntries
    <*> pure (Map.fromListWith Set.union [(from, Set.singleton to) | from `Blocks` to <- blockEdges])
    <*> uniqueByKey "child" [(child, parent) | child `Blocks` parent <- parentEdges]

objectOf :: String -> Value -> Parser Object
objectOf _ (Object fields) = pure fields
objectOf name _ = fail ("expected an object for " <> name)

parseStoredEdge :: GoalIds e -> String -> Key -> Key -> Value -> IdParser e DependencyEdge
parseStoredEdge ids name from to value = do
  fields <- lift (objectOf name value)
  lift (unexpectedFields [from, to] fields)
  parseDependencyEdge ids from to fields

parseGoalEntry :: GoalIds e -> Value -> IdParser e (GoalId, (GoalPayload, GoalStatus))
parseGoalEntry ids value = do
  fields <- lift (objectOf "Goal" value)
  lift (unexpectedFields ["goal", "title", "description", "state"] fields)
  goalId <- goalIdField ids fields "goal"
  payload <- lift (parseGoalPayload fields)
  status <- lift (explicitParseField parseGoalStatus fields "state")
  pure (goalId, (payload, status))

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
encodeAccepted () = object ["accepted" .= Null]

encodeOutcome :: (rejection -> Value) -> (a -> Value) -> Either rejection a -> Value
encodeOutcome encodeRejection _ (Left rejection) = object ["rejected" .= encodeRejection rejection]
encodeOutcome _ encodeResult (Right result) = encodeResult result
