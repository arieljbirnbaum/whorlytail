{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Tenant.BacklogStoreSpec (tests) where

import Control.Exception (SomeException, try)
import Control.Monad (replicateM_, void)
import Data.IORef (IORef, atomicModifyIORef', newIORef)
import System.IO.Unsafe (unsafePerformIO)
import Data.Aeson (Value, encode, object, (.=))
import Data.ByteString.Lazy qualified as LazyByteString
import Data.Text.Encoding (decodeUtf8)
import Data.Map.Strict qualified as Map
import Data.Set qualified as Set
import Data.Text (Text)
import Data.Text qualified as Text
import Data.UUID.Types qualified as UUID
import Database.SQLite.Simple (Only (..), execute, execute_, query_)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Hedgehog (Property, evalIO, forAllWith, property, withTests, (===))
import Hedgehog.Range qualified as Range
import Test.Tasty.Hedgehog (testProperty)
import Whorlytail.Generators (acceptedBacklog, genCommands, showCommands)
import Whorlytail.Json (BacklogDecodeError (..), DecodeError (..), encodeBacklog, encodeBlocks, encodeGoals, encodeParents, plainGoalIds)
import Whorlytail.BacklogCommand
import Whorlytail.Backlog
import Whorlytail.Tenant.Db (PlanDb, planConnection)
import Whorlytail.TestAccounts (newPlan, openPlan, signUp, withTestServer)
import Whorlytail.Tenant.BacklogStore

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Tenant.BacklogStore"
    [ testCase "accepted commands are logged and replayed" acceptedAreReplayed,
      testCase "refused commands are not logged" refusedAreNotLogged,
      testCase "a refused logged command is reported as corruption" refusedLogEntryIsCorruption,
      testCase "an undecodable logged command is reported as corruption" undecodableLogEntryIsCorruption,
      testCase "the log cannot be rewritten" logIsAppendOnly,
      testCase "a snapshot is taken every snapshotInterval accepted commands" snapshotCadence,
      testProperty "snapshot and tail replay equal the backlog the commands produce" snapshotReplayMatches,
      testCase "an undecodable snapshot is skipped and reported" undecodableSnapshotIsSkipped,
      testCase "an invalid snapshot is skipped and reported" invalidSnapshotIsSkipped,
      testCase "a snapshot that contradicts the log is skipped and reported" contradictingSnapshotIsSkipped,
      testCase "a skipped snapshot at the end of the log is replaced in place" badSnapshotAtEndIsReplaced,
      testCase "a skipped snapshot before the tail is replaced by one at the end of the log" badSnapshotBeforeTailIsReplaced
    ]

keys :: IORef Int
keys = unsafePerformIO (newIORef 0)
{-# NOINLINE keys #-}

run :: PlanDb -> BacklogCommand r -> IO (Either LoadError (StoredCommand r))
run tenant command = do
  n <- atomicModifyIORef' keys (\i -> (i + 1, i))
  rows <- query_ (planConnection tenant) "SELECT COALESCE(MAX(sequence), 0) FROM command_log"
  let current = case rows of
        [Only version] -> version
        _ -> 0
  executeCommand tenant (Text.pack (show n)) current command

goalA, goalB :: GoalId
goalA = Uid (UUID.fromWords64 0 1)
goalB = Uid (UUID.fromWords64 0 2)

namedGoal :: Text -> GoalPayload
namedGoal name = GoalPayload {title = name, description = ""}

withTenant :: (PlanDb -> IO a) -> IO a
withTenant action = withTestServer $ \testServer -> do
  session <- signUp testServer "tester"
  plan <- newPlan testServer session 1
  openPlan testServer session plan action

logLength :: PlanDb -> IO Int
logLength tenant = do
  rows <- query_ (planConnection tenant) "SELECT COUNT(*) FROM command_log"
  pure (sum [n | Only n <- rows :: [Only Int]])

expectBacklog :: PlanDb -> IO Backlog
expectBacklog tenant = loadBacklog tenant >>= either (assertFailure . show) (pure . loadedBacklog)

acceptedAreReplayed :: IO ()
acceptedAreReplayed = withTenant $ \tenant -> do
  _ <- run tenant (SetGoal goalA (namedGoal "a"))
  _ <- run tenant (SetGoal goalB (namedGoal "b"))
  _ <- run tenant (AddDependencyEdge (goalA `Blocks` goalB))
  backlog <- expectBacklog tenant
  Map.keys (goals backlog) @?= [goalA, goalB]
  Map.lookup goalA (blocks backlog) @?= Just (Set.singleton goalB)
  logLength tenant >>= (@?= 3)

refusedAreNotLogged :: IO ()
refusedAreNotLogged = withTenant $ \tenant -> do
  _ <- run tenant (SetGoal goalA (namedGoal "a"))
  _ <- run tenant (SetGoal goalB (namedGoal "b"))
  _ <- run tenant (AddDependencyEdge (goalA `Blocks` goalB))
  refused <- run tenant (AddDependencyEdge (goalB `Blocks` goalA))
  case refused of
    Right (StoredRefused (Left _) _) -> pure ()
    other -> assertFailure (show other)
  logLength tenant >>= (@?= 3)

appendRaw :: PlanDb -> Text -> IO ()
appendRaw tenant json =
  execute (planConnection tenant) "INSERT INTO command_log (recorded_at, command) VALUES ('1970-01-01T00:00:00.000Z', ?)" (Only json)

refusedLogEntryIsCorruption :: IO ()
refusedLogEntryIsCorruption = withTenant $ \tenant -> do
  appendRaw tenant "{\"command\":\"setState\",\"state\":\"completed\",\"goal\":\"00000000-0000-0000-0000-000000000001\"}"
  loaded <- loadBacklog tenant
  loaded @?= Left (ReplayRefused (SequenceNumber 1) "{\"command\":\"setState\",\"state\":\"completed\",\"goal\":\"00000000-0000-0000-0000-000000000001\"}")

undecodableLogEntryIsCorruption :: IO ()
undecodableLogEntryIsCorruption = withTenant $ \tenant -> do
  appendRaw tenant "{\"command\":\"explode\"}"
  loaded <- loadBacklog tenant
  case loaded of
    Left (UndecodableLogEntry (SequenceNumber 1) _) -> pure ()
    other -> assertFailure (show other)

logIsAppendOnly :: IO ()
logIsAppendOnly = withTenant $ \tenant -> do
  _ <- run tenant (SetGoal goalA (namedGoal "a"))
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
snapshotCadence = withTenant $ \tenant -> do
  replicateM_ (interval - 1) (run tenant (SetGoal goalA (namedGoal "a")))
  snapshotPositions tenant >>= (@?= [])
  void (run tenant (AddDependencyEdge (goalA `Blocks` goalA)))
  snapshotPositions tenant >>= (@?= [])
  replicateM_ (interval + 1) (run tenant (SetGoal goalA (namedGoal "a")))
  snapshotPositions tenant >>= (@?= [interval, 2 * interval])

snapshotReplayMatches :: Property
snapshotReplayMatches = withTests 8 . property $ do
  commands <- forAllWith showCommands (genCommands (Range.linear (2 * interval) (3 * interval)))
  let (expected, accepted) = acceptedBacklog commands
  loaded <- evalIO . withTenant $ \tenant -> do
    mapM_ (\(SomeBacklogCommand command) -> void (run tenant command)) commands
    (,) <$> loadBacklog tenant <*> snapshotPositions tenant
  fmap loadedBacklog (fst loaded) === Right expected
  fmap skippedSnapshot (fst loaded) === Right Nothing
  snd loaded === [interval * n | n <- [1 .. accepted `div` interval]]

withSnapshottedTenant :: (PlanDb -> IO ()) -> IO ()
withSnapshottedTenant check = withTenant $ \tenant -> do
  replicateM_ (interval - 2) (run tenant (SetGoal goalA (namedGoal "a")))
  _ <- run tenant (SetGoal goalB (namedGoal "b"))
  _ <- run tenant (SetGoal goalA (namedGoal "a"))
  snapshotPositions tenant >>= (@?= [interval])
  check tenant

replaceSnapshot :: PlanDb -> Value -> IO ()
replaceSnapshot tenant replacement =
  execute (planConnection tenant) "UPDATE snapshots SET backlog = ?" (Only (decodeUtf8 (LazyByteString.toStrict (encode replacement))))

undecodableSnapshotIsSkipped :: IO ()
undecodableSnapshotIsSkipped = withSnapshottedTenant $ \tenant -> do
  execute_ (planConnection tenant) "UPDATE snapshots SET backlog = 'not json'"
  loaded <- loadBacklog tenant
  case loaded of
    Right LoadedBacklog {loadedBacklog, skippedSnapshot = Just (SnapshotUndecodable (SequenceNumber position) (UndecodableBacklog (MalformedJson _)))} -> do
      position @?= fromIntegral interval
      Map.keys (goals loadedBacklog) @?= [goalA, goalB]
    other -> assertFailure (show other)

invalidSnapshotIsSkipped :: IO ()
invalidSnapshotIsSkipped = withSnapshottedTenant $ \tenant -> do
  replaceSnapshot tenant (object ["goals" .= encodeGoals plainGoalIds Map.empty, "blocks" .= encodeBlocks plainGoalIds (Map.singleton goalA (Set.singleton goalB)), "parents" .= encodeParents plainGoalIds Map.empty])
  loaded <- loadBacklog tenant
  case loaded of
    Right LoadedBacklog {loadedBacklog, skippedSnapshot = Just (SnapshotUndecodable _ (InvalidBacklog (UnknownGoalInBlocks _)))} ->
      Map.keys (goals loadedBacklog) @?= [goalA, goalB]
    other -> assertFailure (show other)

contradictingSnapshotIsSkipped :: IO ()
contradictingSnapshotIsSkipped = withSnapshottedTenant $ \tenant -> do
  _ <- run tenant (AddDependencyEdge (goalA `Blocks` goalB))
  replaceSnapshot tenant (encodeBacklog plainGoalIds emptyBacklog)
  loaded <- loadBacklog tenant
  case loaded of
    Right LoadedBacklog {loadedBacklog, skippedSnapshot = Just (SnapshotContradictsLog (SequenceNumber position) (ReplayRefused _ _))} -> do
      position @?= fromIntegral interval
      Map.lookup goalA (blocks loadedBacklog) @?= Just (Set.singleton goalB)
    other -> assertFailure (show other)

badSnapshotAtEndIsReplaced :: IO ()
badSnapshotAtEndIsReplaced = withSnapshottedTenant $ \tenant -> do
  execute_ (planConnection tenant) "UPDATE snapshots SET backlog = 'not json'"
  expectRepairedAt tenant interval

badSnapshotBeforeTailIsReplaced :: IO ()
badSnapshotBeforeTailIsReplaced = withSnapshottedTenant $ \tenant -> do
  _ <- run tenant (AddDependencyEdge (goalA `Blocks` goalB))
  replaceSnapshot tenant (encodeBacklog plainGoalIds emptyBacklog)
  expectRepairedAt tenant (interval + 1)

-- The first load skips the bad snapshot and writes a fresh one; the second load uses it
expectRepairedAt :: PlanDb -> Int -> IO ()
expectRepairedAt tenant position = do
  first <- loadBacklog tenant
  replayed <- case first of
    Right LoadedBacklog {loadedBacklog, skippedSnapshot = Just _} -> pure loadedBacklog
    other -> assertFailure (show other)
  snapshotPositions tenant >>= (@?= [position])
  second <- loadBacklog tenant
  case second of
    Right LoadedBacklog {loadedBacklog, skippedSnapshot = Nothing} -> loadedBacklog @?= replayed
    other -> assertFailure (show other)
