module Whorlytail.Backlog
  ( GoalId,
    GoalPayload (..),
    GoalStatus (..),
    Backlog,
    DependencyEdge (..),
    Uid (..),
    GoalNotFoundError (..),
    DependencyCycleError (..),
    SetParentError,
    SetStateError,
    InvalidBacklogError (..),
    BacklogEdit (..),
    EditRejection (..),
    goals,
    blocks,
    parents,
    emptyBacklog,
    fromParts,
    applyEdits,
    setGoal,
    removeGoal,
    addDependencyEdge,
    removeDependencyEdge,
    setParent,
    unsetParent,
    setState,
  )
where

import Control.Monad (MonadPlus, foldM, guard, unless)
import Data.Foldable (traverse_)
import Data.Functor (($>))
import Data.Map.Strict (Map)
import Data.Map.Strict qualified as Map
import Data.Set (Set)
import Data.Set qualified as Set
import Data.Text (Text)
import Data.UUID.Types (UUID)

newtype Uid a = Uid UUID deriving (Eq, Ord, Show)

data Goal

type GoalId = Uid Goal

data GoalPayload = GoalPayload
  { title :: Text,
    description :: Text
  }
  deriving (Eq, Show)

data GoalStatus
  = NeedsAction
  | InProgress
  | Completed
  | Cancelled
  deriving (Eq, Show)

data Backlog = Backlog
  { goals :: Map GoalId (GoalPayload, GoalStatus),
    blocks :: Map GoalId (Set GoalId), -- Acyclic directed graph on goals
    parents :: Map GoalId GoalId -- Directed graph on goals; subgraph of blocks (child blocks parent)
  }
  deriving (Eq, Show)

emptyBacklog :: Backlog
emptyBacklog =
  Backlog
    { goals = Map.empty,
      blocks = Map.empty,
      parents = Map.empty
    }

data DependencyEdge = GoalId `Blocks` GoalId
  deriving (Eq, Show)

infixr 5 :§

type (:§) = Either

data InvalidBacklogError
  = UnknownGoalInBlocks GoalNotFoundError
  | EmptyBlockSet GoalId
  | ParentWithoutBlock DependencyEdge
  | CyclicBlocks DependencyCycleError
  deriving (Eq, Show)

-- Rebuild a backlog from its parts, checking every invariant the mutations maintain
fromParts ::
  Map GoalId (GoalPayload, GoalStatus) ->
  Map GoalId (Set GoalId) ->
  Map GoalId GoalId ->
  Either InvalidBacklogError Backlog
fromParts goalMap blockMap parentMap = do
  traverse_ checkBlockEndpoints [blocker `Blocks` blocked | (blocker, blockedSet) <- Map.toList blockMap, blocked <- Set.toList blockedSet]
  traverse_ (Left . EmptyBlockSet) [blocker | (blocker, blockedSet) <- Map.toList blockMap, Set.null blockedSet]
  traverse_ checkParentIsBlocked [child `Blocks` parent | (child, parent) <- Map.toList parentMap]
  traverse_ checkNoCycle [blocker `Blocks` blocked | (blocker, blockedSet) <- Map.toList blockMap, blocked <- Set.toList blockedSet]
  pure Backlog {goals = goalMap, blocks = blockMap, parents = parentMap}
  where
    checkBlockEndpoints (blocker `Blocks` blocked) = do
      unless (Map.member blocker goalMap) $ Left (UnknownGoalInBlocks (GoalNotFound blocker))
      unless (Map.member blocked goalMap) $ Left (UnknownGoalInBlocks (GoalNotFound blocked))
    checkParentIsBlocked edge@(child `Blocks` parent) =
      unless (Set.member parent (Map.findWithDefault Set.empty child blockMap)) $
        Left (ParentWithoutBlock edge)
    checkNoCycle (blocker `Blocks` blocked) =
      traverse_ (Left . CyclicBlocks . DependencyCycle) (cycleWitness blocker blocked blockMap)

-- Set the data for a goal, creating it if it doesn't exist
setGoal :: GoalId -> GoalPayload -> Backlog -> Backlog
setGoal goalId goalData backlog =
  backlog
    { goals =
        Map.alter
          ( \m -> case m of
              Nothing -> Just (goalData, NeedsAction)
              Just (_, st) -> Just (goalData, st)
          )
          goalId
          (goals backlog)
    }

validate :: (MonadPlus m) => (a -> Bool) -> a -> m a
validate p a = guard (p a) $> a

-- Remove a goal (idempotent)
removeGoal :: GoalId -> Backlog -> Backlog
removeGoal goalId backlog =
  backlog
    { goals = Map.delete goalId (goals backlog),
      blocks =
        Map.mapMaybe (validate (not . Set.null) . Set.delete goalId)
          . Map.delete goalId
          $ blocks backlog,
      parents =
        Map.filter (/= goalId)
          . Map.delete goalId
          $ parents backlog
    }

data DependencyCycleError = DependencyCycle [DependencyEdge]
  deriving (Eq, Show)

data GoalNotFoundError = GoalNotFound GoalId
  deriving (Eq, Show)

insertBlock :: GoalId -> GoalId -> Map GoalId (Set GoalId) -> Map GoalId (Set GoalId)
insertBlock from to = Map.insertWith Set.union from (Set.singleton to)

addEdge :: DependencyEdge -> Backlog -> Backlog
addEdge (blocker `Blocks` blocked) backlog =
  backlog {blocks = insertBlock blocker blocked (blocks backlog)}

writeParent :: GoalId -> GoalId -> Backlog -> Backlog
writeParent child parent backlog =
  backlog {parents = Map.insert child parent (parents backlog)}

-- Vertex path from start to target in the existing blocks graph (inclusive), if any.
findPath :: GoalId -> GoalId -> Map GoalId (Set GoalId) -> Maybe [GoalId]
findPath start target m
  | start == target = Just [start]
  | otherwise = go Set.empty [(start, [start])]
  where
    go _ [] = Nothing
    go visited ((x, path) : rest)
      | Set.member x visited = go visited rest
      | otherwise =
          let visited' = Set.insert x visited
              nexts = Set.toList (Map.findWithDefault Set.empty x m)
           in case filter (== target) nexts of
                (t : _) -> Just (reverse (t : path))
                [] ->
                  go
                    visited'
                    (rest ++ [(n, n : path) | n <- nexts, not (Set.member n visited')])

-- Full cycle that would appear if blocker→blocked were added.
cycleWitness :: GoalId -> GoalId -> Map GoalId (Set GoalId) -> Maybe [DependencyEdge]
cycleWitness blocker blocked m
  | blocker == blocked = Just [blocker `Blocks` blocked]
  | otherwise = do
      path <- findPath blocked blocker m
      pure (zipWith Blocks path (drop 1 path) ++ [blocker `Blocks` blocked])

-- Add a dependency edge between two goals
addDependencyEdge :: DependencyEdge -> Backlog -> Either (GoalNotFoundError :§ DependencyCycleError) Backlog
addDependencyEdge (blocker `Blocks` blocked) backlog = do
  unless (Map.member blocker (goals backlog)) $
    Left (Left (GoalNotFound blocker))
  unless (Map.member blocked (goals backlog)) $
    Left (Left (GoalNotFound blocked))
  case cycleWitness blocker blocked (blocks backlog) of
    Just edges -> Left (Right (DependencyCycle edges))
    Nothing -> Right (addEdge (blocker `Blocks` blocked) backlog)

-- Remove a dependency edge between two goals (idempotent)
removeDependencyEdge :: DependencyEdge -> Backlog -> Backlog
removeDependencyEdge (blocker `Blocks` blocked) backlog =
  backlog
    { blocks = Map.update (validate (not . Set.null) . Set.delete blocked) blocker (blocks backlog),
      parents = case Map.lookup blocker (parents backlog) of
        Just p | p == blocked -> Map.delete blocker (parents backlog)
        _ -> parents backlog
    }

type SetParentError = GoalNotFoundError :§ DependencyCycleError

-- Set the parent of a goal, adding the dependency edge if needed
setParent :: DependencyEdge -> Backlog -> Either SetParentError Backlog
setParent edge@(child `Blocks` parent) backlog = do
  backlog' <- addDependencyEdge edge backlog
  pure (writeParent child parent backlog')

-- Remove the parent of a goal (idempotent)
unsetParent :: GoalId -> Backlog -> Backlog
unsetParent goalId backlog =
  backlog {parents = Map.delete goalId (parents backlog)}

type SetStateError = GoalNotFoundError

-- Set the status of a goal; other goals are unchanged
setState :: GoalStatus -> GoalId -> Backlog -> Either SetStateError Backlog
setState newState goalId backlog = do
  (gd, _) <- maybe (Left (GoalNotFound goalId)) Right (Map.lookup goalId (goals backlog))
  pure backlog {goals = Map.insert goalId (gd, newState) (goals backlog)}

data BacklogEdit
  = EditSetGoal GoalId GoalPayload
  | EditRemoveGoal GoalId
  | EditAddDependency DependencyEdge
  | EditRemoveDependency DependencyEdge
  | EditSetParent DependencyEdge
  | EditUnsetParent GoalId
  | EditSetState GoalStatus GoalId
  deriving (Eq, Show)

data EditRejection
  = EditGoalNotFound Int GoalNotFoundError
  | EditInvalidBacklog InvalidBacklogError
  deriving (Eq, Show)

-- Every edit is applied, including ones that leave the invariants broken.
-- The invariants are checked once, on the backlog the whole list produces.
-- setState of a goal that is absent at that step stops the list there.
applyEdits :: [BacklogEdit] -> Backlog -> Either EditRejection Backlog
applyEdits edits start = do
  edited <- foldM applyOne start (zip [0 :: Int ..] edits)
  case fromParts (goals edited) (blocks edited) (parents edited) of
    Left err -> Left (EditInvalidBacklog err)
    Right checked -> Right checked
  where
    applyOne backlog (index, edit) = case edit of
      EditSetGoal goalId payload -> Right (setGoal goalId payload backlog)
      EditRemoveGoal goalId -> Right (removeGoal goalId backlog)
      EditAddDependency edge -> Right (addEdge edge backlog)
      EditRemoveDependency edge -> Right (removeDependencyEdge edge backlog)
      EditSetParent edge@(child `Blocks` parent) -> Right (writeParent child parent (addEdge edge backlog))
      EditUnsetParent goalId -> Right (unsetParent goalId backlog)
      EditSetState status goalId -> case setState status goalId backlog of
        Left err -> Left (EditGoalNotFound index err)
        Right backlog' -> Right backlog'
