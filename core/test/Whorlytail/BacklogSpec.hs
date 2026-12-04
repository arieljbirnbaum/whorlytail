{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.BacklogSpec (tests) where

import Data.Either (isLeft)
import Data.Map.Strict qualified as Map
import Data.Set (Set)
import Data.Set qualified as Set
import Data.Text (Text)
import Data.UUID.Types qualified as UUID
import Data.Word (Word64)
import Hedgehog (Gen, Property, assert, forAll, property, (===))
import Hedgehog.Gen qualified as Gen
import Hedgehog.Range qualified as Range
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertEqual, assertFailure, testCase, (@?=))
import Test.Tasty.Hedgehog (testProperty)
import Whorlytail.Backlog

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Backlog"
    [ unitTests,
      fromPartsTests,
      propertyTests
    ]

-- Helpers

gid :: Word64 -> GoalId
gid = Uid . UUID.fromWords64 0

gdata :: Text -> GoalPayload
gdata t = GoalPayload {title = t, description = mempty}

expectRight :: (Show e) => Either e a -> IO a
expectRight (Right x) = pure x
expectRight (Left e) = assertFailure ("Expected Right, got Left: " <> show e)

expectLeft :: (Show a) => Either e a -> IO e
expectLeft (Left e) = pure e
expectLeft (Right x) = assertFailure ("Expected Left, got Right: " <> show x)

-- Unit tests

unitTests :: TestTree
unitTests =
  testGroup
    "unit"
    [ testCase "rejects self-loop and multi-hop cycles" $ do
        let p0 = setGoal (gid 2) (gdata "B") $ setGoal (gid 1) (gdata "A") emptyBacklog
        _ <- expectLeft (addDependencyEdge (gid 1 `Blocks` gid 1) p0)
        p1 <- expectRight (addDependencyEdge (gid 1 `Blocks` gid 2) p0)
        _ <- expectLeft (addDependencyEdge (gid 2 `Blocks` gid 1) p1)
        pure (),
      testCase "finishing a parent leaves its descendants' statuses alone" $ do
        let p0 =
              setGoal (gid 3) (gdata "grandchild")
                $ setGoal (gid 2) (gdata "child")
                $ setGoal (gid 1) (gdata "parent") emptyBacklog
        p1 <- expectRight (setParent (gid 2 `Blocks` gid 1) p0)
        p2 <- expectRight (setParent (gid 3 `Blocks` gid 2) p1)
        p3 <- expectRight (setState Completed (gid 1) p2)
        fmap snd (Map.lookup (gid 1) (goals p3)) @?= Just Completed
        fmap snd (Map.lookup (gid 2) (goals p3)) @?= Just NeedsAction
        fmap snd (Map.lookup (gid 3) (goals p3)) @?= Just NeedsAction,
      testCase "reopening a child under a finished parent is allowed" $ do
        let p0 = setGoal (gid 2) (gdata "child") $ setGoal (gid 1) (gdata "parent") emptyBacklog
        p1 <- expectRight (setParent (gid 2 `Blocks` gid 1) p0)
        p2 <- expectRight (setState Completed (gid 2) p1)
        p3 <- expectRight (setState Completed (gid 1) p2)
        p4 <- expectRight (setState NeedsAction (gid 2) p3)
        fmap snd (Map.lookup (gid 1) (goals p4)) @?= Just Completed
        fmap snd (Map.lookup (gid 2) (goals p4)) @?= Just NeedsAction,
      testCase "setParent under a finished parent is allowed" $ do
        let p0 = setGoal (gid 2) (gdata "child") $ setGoal (gid 1) (gdata "parent") emptyBacklog
        p1 <- expectRight (setState Completed (gid 1) p0)
        p2 <- expectRight (setParent (gid 2 `Blocks` gid 1) p1)
        Map.lookup (gid 2) (parents p2) @?= Just (gid 1)
        fmap snd (Map.lookup (gid 2) (goals p2)) @?= Just NeedsAction,
      testCase "completing a goal leaves its dependency edges in place" $ do
        let p0 =
              setGoal (gid 3) (gdata "C")
                $ setGoal (gid 2) (gdata "B")
                $ setGoal (gid 1) (gdata "A") emptyBacklog
        p1 <- foldMRight addDependencyEdge p0 [gid 1 `Blocks` gid 2, gid 2 `Blocks` gid 3]
        p2 <- expectRight (setState Completed (gid 2) p1)
        blocks p2 @?= blocks p1,
      testCase "reparenting keeps prior dependency edge" $ do
        let p0 =
              setGoal (gid 3) (gdata "p2")
                $ setGoal (gid 2) (gdata "p1")
                $ setGoal (gid 1) (gdata "c") emptyBacklog
        p1 <- expectRight (setParent (gid 1 `Blocks` gid 2) p0)
        p2 <- expectRight (setParent (gid 1 `Blocks` gid 3) p1)
        Map.lookup (gid 1) (parents p2) @?= Just (gid 3)
        assertBool "old dependency edge kept" $
          Set.member (gid 2) (Map.findWithDefault Set.empty (gid 1) (blocks p2)),
      testCase "removeDependencyEdge unsets parent when removing parent edge" $ do
        let p0 = setGoal (gid 2) (gdata "p") $ setGoal (gid 1) (gdata "c") emptyBacklog
        p1 <- expectRight (setParent (gid 1 `Blocks` gid 2) p0)
        let p2 = removeDependencyEdge (gid 1 `Blocks` gid 2) p1
        Map.lookup (gid 1) (parents p2) @?= Nothing,
      testCase "removals are idempotent on missing goals and edges" $ do
        let p0 = setGoal (gid 1) (gdata "A") emptyBacklog
        assertEqual "removeGoal missing" p0 (removeGoal (gid 99) p0)
        assertEqual "unsetParent missing" p0 (unsetParent (gid 99) p0)
        assertEqual "removeDependencyEdge missing" p0 (removeDependencyEdge (gid 1 `Blocks` gid 99) p0)
        assertBool "addDependencyEdge missing goal fails" $
          isLeft (addDependencyEdge (gid 1 `Blocks` gid 99) p0),
      testCase "addDependencyEdge then removeDependencyEdge restores the prior backlog" $ do
        let a = gid 1
            b = gid 2
            before = setGoal b (gdata "B") $ setGoal a (gdata "A") emptyBacklog
        added <- expectRight (addDependencyEdge (a `Blocks` b) before)
        let removed = removeDependencyEdge (a `Blocks` b) added
        removed @?= before
        assertBool "blocks has no empty sets" (blocksCanonical removed),
      testCase "removeGoal of the blocked goal leaves only the blocker" $ do
        let a = gid 1
            b = gid 2
            before = setGoal b (gdata "B") $ setGoal a (gdata "A") emptyBacklog
            onlyA = setGoal a (gdata "A") emptyBacklog
        added <- expectRight (addDependencyEdge (a `Blocks` b) before)
        let removed = removeGoal b added
        removed @?= onlyA
        assertBool "blocks has no empty sets" (blocksCanonical removed)
    ]

foldMRight :: (Show e) => (a -> s -> Either e s) -> s -> [a] -> IO s
foldMRight _ s [] = pure s
foldMRight f s (x : xs) = expectRight (f x s) >>= \s' -> foldMRight f s' xs

-- Property tests (Lean spec invariants)

data Op
  = OpSetGoal GoalId Text
  | OpRemoveGoal GoalId
  | OpAddDep DependencyEdge
  | OpRemoveDep DependencyEdge
  | OpSetParent DependencyEdge
  | OpUnsetParent GoalId
  | OpSetState GoalStatus GoalId
  deriving (Show)

genGoalId :: Gen GoalId
genGoalId =
  fmap Uid . UUID.fromWords64
    <$> Gen.element [0, maxBound]
    <*> Gen.word64 (Range.linear 1 4)

genGoalState :: Gen GoalStatus
genGoalState = Gen.element [NeedsAction, InProgress, Completed, Cancelled]

genEdge :: Gen DependencyEdge
genEdge = Blocks <$> genGoalId <*> genGoalId

genOp :: Gen Op
genOp =
  Gen.choice
    [ OpSetGoal <$> genGoalId <*> Gen.text (Range.linear 0 8) Gen.alphaNum,
      OpRemoveGoal <$> genGoalId,
      OpAddDep <$> genEdge,
      OpRemoveDep <$> genEdge,
      OpSetParent <$> genEdge,
      OpUnsetParent <$> genGoalId,
      OpSetState <$> genGoalState <*> genGoalId
    ]

applyOp :: Op -> Backlog -> Backlog
applyOp op p = case op of
  OpSetGoal g t -> setGoal g (gdata t) p
  OpRemoveGoal g -> removeGoal g p
  OpAddDep e -> either (const p) id (addDependencyEdge e p)
  OpRemoveDep e -> removeDependencyEdge e p
  OpSetParent e -> either (const p) id (setParent e p)
  OpUnsetParent g -> unsetParent g p
  OpSetState st g -> either (const p) id (setState st g p)

reachableFrom :: Map.Map GoalId (Set GoalId) -> GoalId -> Set GoalId
reachableFrom adj start = go Set.empty (Set.toList (Map.findWithDefault Set.empty start adj))
  where
    go visited [] = visited
    go visited (x : xs)
      | Set.member x visited = go visited xs
      | otherwise =
          let nexts = Set.toList (Map.findWithDefault Set.empty x adj)
           in go (Set.insert x visited) (nexts <> xs)

blocksCanonical :: Backlog -> Bool
blocksCanonical p = all (not . Set.null) (Map.elems (blocks p))

invariantsHold :: Backlog -> Bool
invariantsHold p =
  let gs = Map.keysSet (goals p)
      bs = blocks p
      ps = parents p
      blocksEndpointsValid =
        all (\(a, outs) -> Set.member a gs && Set.isSubsetOf outs gs) (Map.toList bs)
      parentsSubgraphOfBlocks =
        all (\(c, par) -> Set.member par (Map.findWithDefault Set.empty c bs)) (Map.toList ps)
      acyclic =
        all (\g -> not (Set.member g (reachableFrom bs g))) (Set.toList gs)
   in blocksCanonical p
        && blocksEndpointsValid
        && parentsSubgraphOfBlocks
        && acyclic

fromPartsTests :: TestTree
fromPartsTests =
  testGroup
    "fromParts"
    [ testCase "accepts the parts of a valid backlog" $ do
        backlog <- expectRight (setParent (a `Blocks` b) (setGoal b (gdata "B") (setGoal a (gdata "A") emptyBacklog)))
        fromParts goalsAB (Map.singleton a (Set.singleton b)) (Map.singleton a b) @?= Right backlog,
      testCase "rejects a block to an unknown goal" $
        fromParts goalsAB (Map.singleton a (Set.singleton c)) Map.empty
          @?= Left (UnknownGoalInBlocks (GoalNotFound c)),
      testCase "rejects an empty block set" $
        fromParts goalsAB (Map.singleton a Set.empty) Map.empty
          @?= Left (EmptyBlockSet a),
      testCase "rejects a parent that is not a block" $
        fromParts goalsAB Map.empty (Map.singleton a b)
          @?= Left (ParentWithoutBlock (a `Blocks` b)),
      testCase "rejects cyclic blocks" $
        fromParts goalsAB (Map.fromList [(a, Set.singleton b), (b, Set.singleton a)]) Map.empty
          @?= Left (CyclicBlocks (DependencyCycle [b `Blocks` a, a `Blocks` b])),
      testCase "accepts an unfinished child of a finished parent" $ do
        let finishedB = Map.insert b (gdata "B", Completed) goalsAB
        backlog <- expectRight (fromParts finishedB (Map.singleton a (Set.singleton b)) (Map.singleton a b))
        fmap snd (Map.lookup b (goals backlog)) @?= Just Completed
        fmap snd (Map.lookup a (goals backlog)) @?= Just NeedsAction
    ]
  where
    a = gid 1
    b = gid 2
    c = gid 3
    goalsAB = Map.fromList [(a, (gdata "A", NeedsAction)), (b, (gdata "B", NeedsAction))]

propertyTests :: TestTree
propertyTests =
  testGroup
    "properties"
    [ testProperty "all Lean invariants hold after arbitrary operation sequences" $
        propInvariants,
      testProperty "fromParts accepts the parts of every reachable backlog" $
        propFromPartsRoundTrips
    ]

propInvariants :: Property
propInvariants = property $ do
  ops <- forAll (Gen.list (Range.linear 0 60) genOp)
  let states = scanl (flip applyOp) emptyBacklog ops
  assert (all invariantsHold states)

propFromPartsRoundTrips :: Property
propFromPartsRoundTrips = property $ do
  ops <- forAll (Gen.list (Range.linear 0 60) genOp)
  let p = foldl (flip applyOp) emptyBacklog ops
  fromParts (goals p) (blocks p) (parents p) === Right p