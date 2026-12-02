module Whorlytail.Backlog
  ( GoalId,
    GoalPayload (..),
    GoalStatus (..),
    Backlog,
    DependencyEdge (..),
    Uid (..),
    GoalNotFoundError (..),
    DependencyCycleError (..),
    FinishedParentWithUnfinishedChildError (..),
    SetParentError,
    SetStateError,
    InvalidBacklogError (..),
    isFinished,
    goals,
    blocks,
    parents,
    emptyBacklog,
    fromParts,
    setGoal,
    removeGoal,
    addDependencyEdge,
    removeDependencyEdge,
    setParent,
    unsetParent,
    setState,
    nextGoals,
  )
where

import Algebra.Graph.AdjacencyMap qualified as AM
import Algebra.Graph.AdjacencyMap.Algorithm (reachable)
import Control.Monad (MonadPlus, guard, unless)
import Data.Bifunctor (first)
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

isFinished :: GoalStatus -> Bool
isFinished Completed = True
isFinished Cancelled = True
isFinished NeedsAction = False
isFinished InProgress = False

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
  | UnfinishedChildOfFinishedParent FinishedParentWithUnfinishedChildError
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
  traverse_ checkChildFinished [child `Blocks` parent | (child, parent) <- Map.toList parentMap]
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
    checkChildFinished edge@(child `Blocks` parent) =
      case (Map.lookup child goalMap, Map.lookup parent goalMap) of
        (Just (_, childState), Just (_, parentState))
          | isFinished parentState && not (isFinished childState) ->
              Left (UnfinishedChildOfFinishedParent (UnfinishedChild edge))
        _ -> pure ()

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

blocksAM :: Map GoalId (Set GoalId) -> AM.AdjacencyMap GoalId
blocksAM = AM.fromAdjacencySets . Map.toList

insertBlock :: GoalId -> GoalId -> Map GoalId (Set GoalId) -> Map GoalId (Set GoalId)
insertBlock from to = Map.insertWith Set.union from (Set.singleton to)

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
    Nothing ->
      Right
        backlog
          { blocks = insertBlock blocker blocked (blocks backlog)
          }

-- Remove a dependency edge between two goals (idempotent)
removeDependencyEdge :: DependencyEdge -> Backlog -> Backlog
removeDependencyEdge (blocker `Blocks` blocked) backlog =
  backlog
    { blocks = Map.update (validate (not . Set.null) . Set.delete blocked) blocker (blocks backlog),
      parents = case Map.lookup blocker (parents backlog) of
        Just p | p == blocked -> Map.delete blocker (parents backlog)
        _ -> parents backlog
    }

data FinishedParentWithUnfinishedChildError = UnfinishedChild DependencyEdge
  deriving (Eq, Show)

type SetParentError = GoalNotFoundError :§ FinishedParentWithUnfinishedChildError :§ DependencyCycleError

-- Set the parent of a goal
setParent :: DependencyEdge -> Backlog -> Either SetParentError Backlog
setParent edge@(child `Blocks` parent) backlog = do
  case (Map.lookup child (goals backlog), Map.lookup parent (goals backlog)) of
    (Just (_, cSt), Just (_, pSt))
      | not (isFinished cSt) && isFinished pSt ->
          Left (Right (Left (UnfinishedChild edge)))
    _ -> pure ()
  backlog' <- first (fmap Right) (addDependencyEdge edge backlog)
  pure backlog' {parents = Map.insert child parent (parents backlog')}

-- Remove the parent of a goal (idempotent)
unsetParent :: GoalId -> Backlog -> Backlog
unsetParent goalId backlog =
  backlog {parents = Map.delete goalId (parents backlog)}

type SetStateError = GoalNotFoundError :§ FinishedParentWithUnfinishedChildError

childrenOf :: GoalId -> Map GoalId GoalId -> [GoalId]
childrenOf parentId ps =
  [c | (c, p) <- Map.toList ps, p == parentId]

cancelUnfinishedDescendants :: GoalId -> Map GoalId (GoalPayload, GoalStatus) -> Map GoalId GoalId -> Map GoalId (GoalPayload, GoalStatus)
cancelUnfinishedDescendants root gs ps = go (childrenOf root ps) gs
  where
    go [] acc = acc
    go (c : cs) acc =
      case Map.lookup c acc of
        Just (gd, st)
          | not (isFinished st) ->
              go (childrenOf c ps ++ cs) (Map.insert c (gd, Cancelled) acc)
        _ -> go (childrenOf c ps ++ cs) acc

-- Set the state of a goal
-- Note: Finishing a parent cancels its children
setState :: GoalStatus -> GoalId -> Backlog -> Either SetStateError Backlog
setState newState goalId backlog = do
  (gd, _) <- maybe (Left (Left (GoalNotFound goalId))) Right (Map.lookup goalId (goals backlog))
  unless (isFinished newState) $
    case Map.lookup goalId (parents backlog) of
      Just par
        | Just (_, pSt) <- Map.lookup par (goals backlog),
          isFinished pSt ->
            Left (Right (UnfinishedChild (goalId `Blocks` par)))
      _ -> pure ()
  let goals' = Map.insert goalId (gd, newState) (goals backlog)
      goals''
        | isFinished newState = cancelUnfinishedDescendants goalId goals' (parents backlog)
        | otherwise = goals'
  pure backlog {goals = goals''}

-- Return all unfinished goals not blocked (transitively) by other unfinished goals
nextGoals :: Backlog -> Set GoalId
nextGoals backlog =
  let unfinished =
        Set.fromList
          [g | (g, (_, st)) <- Map.toList (goals backlog), not (isFinished st)]
      am = blocksAM (blocks backlog)
      blockedByUnfinished =
        Set.unions
          [ Set.fromList (reachable am u) Set.\\ Set.singleton u
          | u <- Set.toList unfinished
          ]
   in unfinished Set.\\ blockedByUnfinished
