{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Tenant.BacklogStoreSpec (tests) where

import Control.Exception (SomeException, try)
import Control.Monad (replicateM_, void)
import Data.Aeson (Value, encode, object, (.=))
import Data.ByteString.Lazy qualified as LazyByteString
import Data.Text.Encoding (decodeUtf8)
import Data.Map.Strict qualified as Map
import Data.Set qualified as Set
import Data.Text (Text)
import Data.UUID.Types qualified as UUID
import Database.SQLite.Simple (Only (..), execute, execute_, query_)
import System.Directory (createDirectory)
import System.FilePath ((</>))
import System.IO.Temp (withSystemTempDirectory)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Hedgehog (Property, evalIO, forAllWith, property, withTests, (===))
import Hedgehog.Range qualified as Range
import Test.Tasty.Hedgehog (testProperty)
import Whorlytail.Generators (acceptedBacklog, genCommands, showCommands)
import Whorlytail.Json (BacklogDecodeError (..), encodeBlocks, encodeGoals, encodeParents, encodeBacklog)
import Whorlytail.Accounts.Db (openAccountsDb, insertInvite, redeemInvite)
import Whorlytail.Accounts.Invite (inviteCodeHash, newInviteCode)
import Whorlytail.Accounts.Password (hashPassword)
import Whorlytail.Accounts.Session (Session, authenticate, startSession)
import Whorlytail.Accounts.Types
import Whorlytail.BacklogCommand
import Whorlytail.Backlog
import Whorlytail.Tenant.Db (TenantDb, tenantConnection, withTenantDb)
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
      testCase "a snapshot that contradicts the log is skipped and reported" contradictingSnapshotIsSkipped
    ]

goalA, goalB :: GoalId
goalA = Uid (UUID.fromWords64 0 1)
goalB = Uid (UUID.fromWords64 0 2)

namedGoal :: Text -> GoalPayload
namedGoal name = GoalPayload {title = name, description = ""}

withTenant :: (TenantDb -> IO a) -> IO a
withTenant action = withSystemTempDirectory "whorlytail-test" $ \dir -> do
  let tenantsDir = dir </> "tenants"
  createDirectory tenantsDir
  session <- signedUpSession (dir </> "accounts.sqlite")
  withTenantDb tenantsDir session action >>= either (assertFailure . show) pure

signedUpSession :: FilePath -> IO Session
signedUpSession accountsPath = do
  db <- openAccountsDb accountsPath
  invite <- newInviteCode
  insertInvite db (inviteCodeHash invite)
  hashed <- hashPassword (Password "pw") >>= either (assertFailure . show) pure
  accountId <- redeemInvite db (inviteCodeHash invite) (Username "tester") hashed >>= either (assertFailure . show) pure
  token <- startSession db accountId
  authenticate db token >>= maybe (assertFailure "session not found") pure

logLength :: TenantDb -> IO Int
logLength tenant = do
  rows <- query_ (tenantConnection tenant) "SELECT COUNT(*) FROM command_log"
  pure (sum [n | Only n <- rows :: [Only Int]])

expectBacklog :: TenantDb -> IO Backlog
expectBacklog tenant = loadBacklog tenant >>= either (assertFailure . show) (pure . loadedBacklog)

acceptedAreReplayed :: IO ()
acceptedAreReplayed = withTenant $ \tenant -> do
  _ <- executeCommand tenant (SetGoal goalA (namedGoal "a"))
  _ <- executeCommand tenant (SetGoal goalB (namedGoal "b"))
  _ <- executeCommand tenant (AddDependencyEdge (goalA `Blocks` goalB))
  backlog <- expectBacklog tenant
  Map.keys (goals backlog) @?= [goalA, goalB]
  nextGoals backlog @?= Set.singleton goalA
  logLength tenant >>= (@?= 3)

refusedAreNotLogged :: IO ()
refusedAreNotLogged = withTenant $ \tenant -> do
  _ <- executeCommand tenant (SetGoal goalA (namedGoal "a"))
  _ <- executeCommand tenant (SetGoal goalB (namedGoal "b"))
  _ <- executeCommand tenant (AddDependencyEdge (goalA `Blocks` goalB))
  refused <- executeCommand tenant (AddDependencyEdge (goalB `Blocks` goalA))
  assertBool "cycle should be refused" (either (const False) (either (const True) (const False)) refused)
  logLength tenant >>= (@?= 3)

appendRaw :: TenantDb -> Text -> IO ()
appendRaw tenant json =
  execute (tenantConnection tenant) "INSERT INTO command_log (recorded_at, command) VALUES ('1970-01-01T00:00:00.000Z', ?)" (Only json)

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
  _ <- executeCommand tenant (SetGoal goalA (namedGoal "a"))
  rewritten <- try (execute_ (tenantConnection tenant) "UPDATE command_log SET command = '{}'")
  deleted <- try (execute_ (tenantConnection tenant) "DELETE FROM command_log")
  assertBool "update must fail" (isFailure rewritten)
  assertBool "delete must fail" (isFailure deleted)
  where
    isFailure :: Either SomeException () -> Bool
    isFailure = either (const True) (const False)

snapshotPositions :: TenantDb -> IO [Int]
snapshotPositions tenant = do
  rows <- query_ (tenantConnection tenant) "SELECT last_sequence FROM snapshots ORDER BY last_sequence"
  pure [n | Only n <- rows]

interval :: Int
interval = fromIntegral snapshotInterval

snapshotCadence :: IO ()
snapshotCadence = withTenant $ \tenant -> do
  replicateM_ (interval - 1) (executeCommand tenant (SetGoal goalA (namedGoal "a")))
  snapshotPositions tenant >>= (@?= [])
  void (executeCommand tenant (AddDependencyEdge (goalA `Blocks` goalA)))
  snapshotPositions tenant >>= (@?= [])
  replicateM_ (interval + 1) (executeCommand tenant (SetGoal goalA (namedGoal "a")))
  snapshotPositions tenant >>= (@?= [interval, 2 * interval])

snapshotReplayMatches :: Property
snapshotReplayMatches = withTests 8 . property $ do
  commands <- forAllWith showCommands (genCommands (Range.linear (2 * interval) (3 * interval)))
  let (expected, accepted) = acceptedBacklog commands
  loaded <- evalIO . withTenant $ \tenant -> do
    mapM_ (\(SomeBacklogCommand command) -> void (executeCommand tenant command)) commands
    (,) <$> loadBacklog tenant <*> snapshotPositions tenant
  fmap loadedBacklog (fst loaded) === Right expected
  fmap skippedSnapshot (fst loaded) === Right Nothing
  snd loaded === [interval * n | n <- [1 .. accepted `div` interval]]

withSnapshottedTenant :: (TenantDb -> IO ()) -> IO ()
withSnapshottedTenant check = withTenant $ \tenant -> do
  replicateM_ (interval - 2) (executeCommand tenant (SetGoal goalA (namedGoal "a")))
  _ <- executeCommand tenant (SetGoal goalB (namedGoal "b"))
  _ <- executeCommand tenant (SetGoal goalA (namedGoal "a"))
  snapshotPositions tenant >>= (@?= [interval])
  check tenant

replaceSnapshot :: TenantDb -> Value -> IO ()
replaceSnapshot tenant replacement =
  execute (tenantConnection tenant) "UPDATE snapshots SET backlog = ?" (Only (decodeUtf8 (LazyByteString.toStrict (encode replacement))))

undecodableSnapshotIsSkipped :: IO ()
undecodableSnapshotIsSkipped = withSnapshottedTenant $ \tenant -> do
  execute_ (tenantConnection tenant) "UPDATE snapshots SET backlog = 'not json'"
  loaded <- loadBacklog tenant
  case loaded of
    Right LoadedBacklog {loadedBacklog, skippedSnapshot = Just (SnapshotUndecodable (SequenceNumber position) (MalformedBacklog _))} -> do
      position @?= fromIntegral interval
      Map.keys (goals loadedBacklog) @?= [goalA, goalB]
    other -> assertFailure (show other)

invalidSnapshotIsSkipped :: IO ()
invalidSnapshotIsSkipped = withSnapshottedTenant $ \tenant -> do
  replaceSnapshot tenant (object ["goals" .= encodeGoals Map.empty, "blocks" .= encodeBlocks (Map.singleton goalA (Set.singleton goalB)), "parents" .= encodeParents Map.empty])
  loaded <- loadBacklog tenant
  case loaded of
    Right LoadedBacklog {loadedBacklog, skippedSnapshot = Just (SnapshotUndecodable _ (InvalidBacklog (UnknownGoalInBlocks _)))} ->
      Map.keys (goals loadedBacklog) @?= [goalA, goalB]
    other -> assertFailure (show other)

contradictingSnapshotIsSkipped :: IO ()
contradictingSnapshotIsSkipped = withSnapshottedTenant $ \tenant -> do
  _ <- executeCommand tenant (AddDependencyEdge (goalA `Blocks` goalB))
  replaceSnapshot tenant (encodeBacklog emptyBacklog)
  loaded <- loadBacklog tenant
  case loaded of
    Right LoadedBacklog {loadedBacklog, skippedSnapshot = Just (SnapshotContradictsLog (SequenceNumber position) (ReplayRefused _ _))} -> do
      position @?= fromIntegral interval
      nextGoals loadedBacklog @?= Set.singleton goalA
    other -> assertFailure (show other)
