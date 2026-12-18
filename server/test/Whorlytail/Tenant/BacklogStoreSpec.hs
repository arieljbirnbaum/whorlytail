{-# LANGUAGE OverloadedStrings #-}
{-# LANGUAGE RankNTypes #-}

module Whorlytail.Tenant.BacklogStoreSpec (tests) where

import Control.Exception (SomeException, try)
import Control.Monad (replicateM_, void)
import Data.IORef (atomicModifyIORef', newIORef)
import Data.Aeson (Value, encode, object, (.=))
import Data.ByteString.Lazy qualified as LazyByteString
import Data.Text.Encoding (decodeUtf8)
import Data.Map.Strict qualified as Map
import Data.Set qualified as Set
import Data.Text (Text)
import Data.Text qualified as Text
import Data.Time (UTCTime (..), fromGregorian)
import Data.UUID.Types qualified as UUID
import Database.SQLite.Simple (Only (..), execute, execute_, query_)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Hedgehog (Property, evalIO, forAllWith, property, withTests, (===))
import Hedgehog.Range qualified as Range
import Test.Tasty.Hedgehog (testProperty)
import Whorlytail.Generators (acceptedBacklog, genCommands, showCommands)
import Whorlytail.Json (DecodeError (..), PlanDecodeError (..), encodeBacklog, encodeBlocks, encodeGoals, encodeParents, encodePlan, plainGoalIds, plainPlanIds)
import Whorlytail.Plan (CycleId, CycleOverlapError (..), TrackId, emptyPlan, planBacklog)
import Whorlytail.BacklogCommand
import Whorlytail.Backlog
import Whorlytail.Tenant.Db (PlanDb, planConnection)
import Whorlytail.TestAccounts (newPlan, openPlan, signUp, withTestServer)
import Whorlytail.Tenant.BacklogStore
import Whorlytail.Wire.Plan (WireInterval (..))
import Whorlytail.Wire.Time (WireDateTime (..))

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Tenant.BacklogStore"
    [ testCase "accepted commands are logged and replayed" acceptedAreReplayed,
      testCase "a bulk command is one log row and replays as a batch" bulkIsOneLogRow,
      testCase "a refused bulk changes nothing" refusedBulkChangesNothing,
      testCase "refused commands are not logged" refusedAreNotLogged,
      testCase "a refused logged command is reported as corruption" refusedLogEntryIsCorruption,
      testCase "an undecodable logged command is reported as corruption" undecodableLogEntryIsCorruption,
      testCase "a flat legacy dependency log entry still replays" flatLegacyDependencyReplays,
      testCase "the log cannot be rewritten" logIsAppendOnly,
      testCase "a snapshot is taken every snapshotInterval accepted commands" snapshotCadence,
      testProperty "snapshot and tail replay equal the backlog the commands produce" snapshotReplayMatches,
      testCase "an undecodable snapshot is skipped and reported" undecodableSnapshotIsSkipped,
      testCase "an invalid snapshot is skipped and reported" invalidSnapshotIsSkipped,
      testCase "a snapshot that contradicts the log is skipped and reported" contradictingSnapshotIsSkipped,
      testCase "a skipped snapshot at the end of the log is replaced in place" badSnapshotAtEndIsReplaced,
      testCase "a skipped snapshot before the tail is replaced by one at the end of the log" badSnapshotBeforeTailIsReplaced,
      testCase "cycleOverlap witness matches after snapshot reload and full replay" overlapWitnessSurvivesSnapshot,
      testCase "moveCycle after snapshot reload keeps destination-track overlap witnesses" moveCycleOverlapWitnessSurvivesSnapshot
    ]

newtype Apply = Apply (forall r. BacklogCommand r -> IO (Either LoadError (StoredCommand r)))

apply :: Apply -> BacklogCommand r -> IO (Either LoadError (StoredCommand r))
apply (Apply command) = command

goalA, goalB :: GoalId
goalA = Uid (UUID.fromWords64 0 1)
goalB = Uid (UUID.fromWords64 0 2)

namedGoal :: Text -> GoalPayload
namedGoal name = GoalPayload {title = name, description = ""}

withTenant :: (PlanDb -> Apply -> IO a) -> IO a
withTenant action = withTestServer $ \testServer -> do
  session <- signUp testServer "tester"
  plan <- newPlan testServer session 1
  openPlan testServer session plan $ \tenant -> do
    keys <- newIORef (0 :: Int)
    let command :: BacklogCommand r -> IO (Either LoadError (StoredCommand r))
        command backlogCommand = do
          n <- atomicModifyIORef' keys (\i -> (i + 1, i))
          rows <- query_ (planConnection tenant) "SELECT COALESCE(MAX(sequence), 0) FROM command_log"
          let current = case rows of
                [Only version] -> version
                _ -> 0
          executeCommand tenant (Text.pack (show n)) current backlogCommand
    action tenant (Apply command)

logLength :: PlanDb -> IO Int
logLength tenant = do
  rows <- query_ (planConnection tenant) "SELECT COUNT(*) FROM command_log"
  pure (sum [n | Only n <- rows :: [Only Int]])

expectBacklog :: PlanDb -> IO Backlog
expectBacklog tenant = loadPlan tenant >>= either (assertFailure . show) (pure . planBacklog . loadedPlan)

acceptedAreReplayed :: IO ()
acceptedAreReplayed = withTenant $ \tenant commands -> do
  _ <- apply commands (SetGoal goalA (namedGoal "a"))
  _ <- apply commands (SetGoal goalB (namedGoal "b"))
  _ <- apply commands (AddDependencyEdge (goalA `Blocks` goalB))
  backlog <- expectBacklog tenant
  Map.keys (goals backlog) @?= [goalA, goalB]
  Map.lookup goalA (blocks backlog) @?= Just (Set.singleton goalB)
  logLength tenant >>= (@?= 3)

bulkIsOneLogRow :: IO ()
bulkIsOneLogRow = withTenant $ \tenant _ -> do
  _ <- executeCommand tenant "a" 0 (SetGoal goalA (namedGoal "a"))
  _ <- executeCommand tenant "b" 1 (SetGoal goalB (namedGoal "b"))
  _ <- executeCommand tenant "edge" 2 (AddDependencyEdge (goalA `Blocks` goalB))
  applied <- executeCommand tenant "rewire" 3 rewire
  case applied of
    Right (StoredApplied (Right ()) 4) -> pure ()
    other -> assertFailure (show other)
  logLength tenant >>= (@?= 4)
  rows <- query_ (planConnection tenant) "SELECT command FROM command_log WHERE sequence = 4"
  case rows of
    [Only command] -> assertBool "the row is the batch" ("\"bulk\"" `Text.isInfixOf` command)
    other -> assertFailure (show (other :: [Only Text]))
  backlog <- expectBacklog tenant
  Map.lookup goalB (blocks backlog) @?= Just (Set.singleton goalA)
  Map.lookup goalA (blocks backlog) @?= Nothing
  fmap snd (Map.lookup goalA (goals backlog)) @?= Just Completed
  repeated <- executeCommand tenant "rewire" 0 (Bulk [])
  case repeated of
    Right (StoredRepeated 4) -> pure ()
    other -> assertFailure (show other)
  logLength tenant >>= (@?= 4)
  where
    rewire =
      Bulk
        [ SomeBacklogCommand (AddDependencyEdge (goalB `Blocks` goalA)),
          SomeBacklogCommand (SetState Completed goalA),
          SomeBacklogCommand (RemoveDependencyEdge (goalA `Blocks` goalB))
        ]

refusedBulkChangesNothing :: IO ()
refusedBulkChangesNothing = withTenant $ \tenant _ -> do
  _ <- executeCommand tenant "a" 0 (SetGoal goalA (namedGoal "a"))
  _ <- executeCommand tenant "b" 1 (SetGoal goalB (namedGoal "b"))
  _ <- executeCommand tenant "edge" 2 (AddDependencyEdge (goalA `Blocks` goalB))
  let missing = Uid (UUID.fromWords64 0 9)
      goalC = Uid (UUID.fromWords64 0 3)
  cyclic <- executeCommand tenant "cycle" 3 (Bulk [SomeBacklogCommand (AddDependencyEdge (goalB `Blocks` goalA))])
  case cyclic of
    Right (StoredRefused (Left (InvalidFinalState (CyclicBlocks (DependencyCycle edges)))) 3)
      | edges == [goalB `Blocks` goalA, goalA `Blocks` goalB] -> pure ()
    other -> assertFailure (show other)
  failed <-
    executeCommand
      tenant
      "missing"
      3
      ( Bulk
          [ SomeBacklogCommand (SetGoal goalC (namedGoal "c")),
            SomeBacklogCommand (SetState Completed missing)
          ]
      )
  case failed of
    Right (StoredRefused (Left (CommandFailed 1 (FailedGoalNotFound (GoalNotFound goal)))) 3) -> goal @?= missing
    other -> assertFailure (show other)
  logLength tenant >>= (@?= 3)
  backlog <- expectBacklog tenant
  Map.lookup goalA (blocks backlog) @?= Just (Set.singleton goalB)
  Map.member goalC (goals backlog) @?= False
  retried <- executeCommand tenant "missing" 3 (SetGoal goalC (namedGoal "c"))
  case retried of
    Right (StoredApplied () 4) -> pure ()
    other -> assertFailure (show other)
  backlog' <- expectBacklog tenant
  Map.member goalC (goals backlog') @?= True

refusedAreNotLogged :: IO ()
refusedAreNotLogged = withTenant $ \tenant commands -> do
  _ <- apply commands (SetGoal goalA (namedGoal "a"))
  _ <- apply commands (SetGoal goalB (namedGoal "b"))
  _ <- apply commands (AddDependencyEdge (goalA `Blocks` goalB))
  refused <- apply commands (AddDependencyEdge (goalB `Blocks` goalA))
  case refused of
    Right (StoredRefused (Left _) _) -> pure ()
    other -> assertFailure (show other)
  logLength tenant >>= (@?= 3)

appendRaw :: PlanDb -> Text -> IO ()
appendRaw tenant json =
  execute (planConnection tenant) "INSERT INTO command_log (recorded_at, command) VALUES ('1970-01-01T00:00:00.000Z', ?)" (Only json)

refusedLogEntryIsCorruption :: IO ()
refusedLogEntryIsCorruption = withTenant $ \tenant _ -> do
  appendRaw tenant "{\"command\":\"setState\",\"state\":\"completed\",\"goal\":\"00000000-0000-0000-0000-000000000001\"}"
  loaded <- loadPlan tenant
  case loaded of
    Left (ReplayRefused (SequenceNumber 1) "{\"command\":\"setState\",\"state\":\"completed\",\"goal\":\"00000000-0000-0000-0000-000000000001\"}") ->
      pure ()
    other -> assertFailure (show other)

undecodableLogEntryIsCorruption :: IO ()
undecodableLogEntryIsCorruption = withTenant $ \tenant _ -> do
  appendRaw tenant "{\"command\":\"explode\"}"
  loaded <- loadPlan tenant
  case loaded of
    Left (UndecodableLogEntry (SequenceNumber 1) _) -> pure ()
    other -> assertFailure (show other)

flatLegacyDependencyReplays :: IO ()
flatLegacyDependencyReplays = withTenant $ \tenant _ -> do
  _ <- executeCommand tenant "a" 0 (SetGoal goalA (namedGoal "a"))
  _ <- executeCommand tenant "b" 1 (SetGoal goalB (namedGoal "b"))
  appendRaw
    tenant
    "{\"command\":\"addDependencyEdge\",\"blocker\":\"00000000-0000-0000-0000-000000000001\",\"blocked\":\"00000000-0000-0000-0000-000000000002\"}"
  backlog <- expectBacklog tenant
  Map.lookup goalA (blocks backlog) @?= Just (Set.singleton goalB)
  logLength tenant >>= (@?= 3)

logIsAppendOnly :: IO ()
logIsAppendOnly = withTenant $ \tenant commands -> do
  _ <- apply commands (SetGoal goalA (namedGoal "a"))
  rewritten <- try (execute_ (planConnection tenant) "UPDATE command_log SET command = '{}'")
  deleted <- try (execute_ (planConnection tenant) "DELETE FROM command_log")
  assertBool "update must fail" (isFailure rewritten)
  assertBool "delete must fail" (isFailure deleted)
  where
    isFailure :: Either SomeException () -> Bool
    isFailure = either (const True) (const False)

snapshotPositions :: PlanDb -> IO [Int]
snapshotPositions tenant = do
  rows <- query_ (planConnection tenant) "SELECT last_sequence FROM snapshots ORDER BY last_sequence"
  pure [n | Only n <- rows]

interval :: Int
interval = fromIntegral snapshotInterval

snapshotCadence :: IO ()
snapshotCadence = withTenant $ \tenant commands -> do
  replicateM_ (interval - 1) (apply commands (SetGoal goalA (namedGoal "a")))
  snapshotPositions tenant >>= (@?= [])
  void (apply commands (AddDependencyEdge (goalA `Blocks` goalA)))
  snapshotPositions tenant >>= (@?= [])
  replicateM_ (interval + 1) (apply commands (SetGoal goalA (namedGoal "a")))
  snapshotPositions tenant >>= (@?= [interval, 2 * interval])

snapshotReplayMatches :: Property
snapshotReplayMatches = withTests 8 . property $ do
  commands <- forAllWith showCommands (genCommands (Range.linear (2 * interval) (3 * interval)))
  let (expected, accepted) = acceptedBacklog commands
  loaded <- evalIO . withTenant $ \tenant applyOne -> do
    mapM_ (\(SomeBacklogCommand command) -> void (apply applyOne command)) commands
    (,) <$> loadPlan tenant <*> snapshotPositions tenant
  replayed <- case fst loaded of
    Right LoadedPlan {loadedPlan = plan, skippedSnapshot = Nothing} ->
      pure (planBacklog plan)
    other -> evalIO (assertFailure (show other))
  replayed === expected
  snd loaded === [interval * n | n <- [1 .. accepted `div` interval]]

withSnapshottedTenant :: (PlanDb -> Apply -> IO ()) -> IO ()
withSnapshottedTenant check = withTenant $ \tenant commands -> do
  replicateM_ (interval - 2) (apply commands (SetGoal goalA (namedGoal "a")))
  _ <- apply commands (SetGoal goalB (namedGoal "b"))
  _ <- apply commands (SetGoal goalA (namedGoal "a"))
  snapshotPositions tenant >>= (@?= [interval])
  check tenant commands

replaceSnapshot :: PlanDb -> Value -> IO ()
replaceSnapshot tenant replacement =
  execute (planConnection tenant) "UPDATE snapshots SET backlog = ?" (Only (decodeUtf8 (LazyByteString.toStrict (encode replacement))))

undecodableSnapshotIsSkipped :: IO ()
undecodableSnapshotIsSkipped = withSnapshottedTenant $ \tenant _ -> do
  execute_ (planConnection tenant) "UPDATE snapshots SET backlog = 'not json'"
  loaded <- loadPlan tenant
  case loaded of
    Right LoadedPlan {loadedPlan, skippedSnapshot = Just (SnapshotUndecodable (SequenceNumber position) (UndecodablePlan (MalformedJson _)))} -> do
      position @?= fromIntegral interval
      Map.keys (goals (planBacklog loadedPlan)) @?= [goalA, goalB]
    other -> assertFailure (show other)

invalidSnapshotIsSkipped :: IO ()
invalidSnapshotIsSkipped = withSnapshottedTenant $ \tenant _ -> do
  replaceSnapshot tenant (object ["goals" .= encodeGoals plainGoalIds Map.empty, "blocks" .= encodeBlocks plainGoalIds (Map.singleton goalA (Set.singleton goalB)), "parents" .= encodeParents plainGoalIds Map.empty])
  loaded <- loadPlan tenant
  case loaded of
    Right LoadedPlan {loadedPlan = plan, skippedSnapshot = Just (SnapshotUndecodable _ _)} ->
      Map.keys (goals (planBacklog plan)) @?= [goalA, goalB]
    other -> assertFailure (show other)

contradictingSnapshotIsSkipped :: IO ()
contradictingSnapshotIsSkipped = withSnapshottedTenant $ \tenant commands -> do
  _ <- apply commands (AddDependencyEdge (goalA `Blocks` goalB))
  replaceSnapshot tenant (encodePlan plainPlanIds emptyPlan)
  loaded <- loadPlan tenant
  case loaded of
    Right LoadedPlan {loadedPlan, skippedSnapshot = Just (SnapshotContradictsLog (SequenceNumber position) (ReplayRefused _ _))} -> do
      position @?= fromIntegral interval
      Map.lookup goalA (blocks (planBacklog loadedPlan)) @?= Just (Set.singleton goalB)
    other -> assertFailure (show other)

badSnapshotAtEndIsReplaced :: IO ()
badSnapshotAtEndIsReplaced = withSnapshottedTenant $ \tenant _ -> do
  execute_ (planConnection tenant) "UPDATE snapshots SET backlog = 'not json'"
  expectRepairedAt tenant interval

badSnapshotBeforeTailIsReplaced :: IO ()
badSnapshotBeforeTailIsReplaced = withSnapshottedTenant $ \tenant commands -> do
  _ <- apply commands (AddDependencyEdge (goalA `Blocks` goalB))
  replaceSnapshot tenant (encodeBacklog plainGoalIds emptyBacklog)
  expectRepairedAt tenant (interval + 1)

-- The first load skips the bad snapshot and writes a fresh one; the second load uses it
expectRepairedAt :: PlanDb -> Int -> IO ()
expectRepairedAt tenant position = do
  first <- loadPlan tenant
  replayed <- case first of
    Right LoadedPlan {loadedPlan, skippedSnapshot = Just _} -> pure loadedPlan
    other -> assertFailure (show other)
  snapshotPositions tenant >>= (@?= [position])
  second <- loadPlan tenant
  case second of
    Right LoadedPlan {loadedPlan, skippedSnapshot = Nothing} -> planBacklog loadedPlan @?= planBacklog replayed
    other -> assertFailure (show other)

wireUtc :: (Integer, Int, Int) -> (Integer, Int, Int) -> WireInterval
wireUtc (y0, m0, d0) (y1, m1, d1) =
  WireInterval
    (WireFixed (UTCTime (fromGregorian y0 m0 d0) 0) "UTC")
    (WireFixed (UTCTime (fromGregorian y1 m1 d1) 0) "UTC")

writeHeadSnapshot :: PlanDb -> IO ()
writeHeadSnapshot tenant = do
  loaded <- loadPlan tenant
  case loaded of
    Right LoadedPlan {loadedPlan = plan, loadedVersion = position} ->
      execute
        (planConnection tenant)
        "INSERT OR REPLACE INTO snapshots (last_sequence, created_at, backlog) VALUES (?, '1970-01-01T00:00:00.000Z', ?)"
        (position, decodeUtf8 (LazyByteString.toStrict (encode (encodePlan plainPlanIds plan))))
    other -> assertFailure (show other)

overlapWitness :: Apply -> TrackId -> CycleId -> WireInterval -> IO CycleId
overlapWitness commands track spanId spanning = do
  refused <- apply commands (AddCycle track spanId spanning)
  case refused of
    Right (StoredRefused (Left (RefusedCycleOverlap (CycleOverlap _ (existing, _) _))) _) ->
      pure existing
    other -> assertFailure ("expected cycleOverlap, got " <> show other)

overlapWitnessSurvivesSnapshot :: IO ()
overlapWitnessSurvivesSnapshot = withTenant $ \tenant commands -> do
  let track = Uid (UUID.fromWords64 1 1)
      -- Larger id and later start, inserted first so Map/start order would prefer the other.
      firstInserted = Uid (UUID.fromWords64 2 2)
      secondInserted = Uid (UUID.fromWords64 2 1)
      spanningId = Uid (UUID.fromWords64 2 3)
      firstInterval = wireUtc (2026, 12, 8) (2026, 12, 15)
      secondInterval = wireUtc (2026, 12, 1) (2026, 12, 8)
      spanning = wireUtc (2026, 12, 1) (2026, 12, 15)
  _ <- apply commands (AddTrack track 0)
  _ <- apply commands (AddCycle track firstInserted firstInterval)
  _ <- apply commands (AddCycle track secondInserted secondInterval)
  writeHeadSnapshot tenant
  fromSnapshot <- overlapWitness commands track spanningId spanning
  fromSnapshot @?= firstInserted
  execute_ (planConnection tenant) "DELETE FROM snapshots"
  fromReplay <- overlapWitness commands track spanningId spanning
  fromReplay @?= firstInserted

-- Cross-track insert then move: append-on-moveCycle keeps per-track snapshot order
-- aligned with full replay for the destination-track overlap witness.
moveCycleOverlapWitnessSurvivesSnapshot :: IO ()
moveCycleOverlapWitnessSurvivesSnapshot = withTenant $ \tenant commands -> do
  let track1 = Uid (UUID.fromWords64 1 1)
      track2 = Uid (UUID.fromWords64 1 2)
      moved = Uid (UUID.fromWords64 2 1)
      alreadyOnDest = Uid (UUID.fromWords64 2 2)
      spanningId = Uid (UUID.fromWords64 2 3)
      onTrack2 = wireUtc (2026, 12, 1) (2026, 12, 8)
      onTrack1 = wireUtc (2026, 12, 8) (2026, 12, 15)
      spanning = wireUtc (2026, 12, 1) (2026, 12, 15)
  _ <- apply commands (AddTrack track1 0)
  _ <- apply commands (AddTrack track2 1)
  _ <- apply commands (AddCycle track2 moved onTrack2)
  _ <- apply commands (AddCycle track1 alreadyOnDest onTrack1)
  writeHeadSnapshot tenant
  movedResult <- apply commands (MoveCycle moved track1)
  case movedResult of
    Right (StoredApplied (Right ()) _) -> pure ()
    other -> assertFailure ("expected moveCycle accepted, got " <> show other)
  fromSnapshot <- overlapWitness commands track1 spanningId spanning
  fromSnapshot @?= alreadyOnDest
  execute_ (planConnection tenant) "DELETE FROM snapshots"
  fromReplay <- overlapWitness commands track1 spanningId spanning
  fromReplay @?= alreadyOnDest
