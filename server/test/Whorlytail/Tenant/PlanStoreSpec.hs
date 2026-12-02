{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Tenant.PlanStoreSpec (tests) where

import Control.Exception (SomeException, try)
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
import Whorlytail.Accounts.Db (openAccountsDb, insertInvite, redeemInvite)
import Whorlytail.Accounts.Invite (inviteCodeHash, newInviteCode)
import Whorlytail.Accounts.Password (hashPassword)
import Whorlytail.Accounts.Session (Session, authenticate, startSession)
import Whorlytail.Accounts.Types
import Whorlytail.Api.Command
import Whorlytail.Plan
import Whorlytail.Tenant.Db (TenantDb, tenantConnection, withTenantDb)
import Whorlytail.Tenant.PlanStore

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Tenant.PlanStore"
    [ testCase "accepted commands are logged and replayed" acceptedAreReplayed,
      testCase "refused commands are not logged" refusedAreNotLogged,
      testCase "a refused logged command is reported as corruption" refusedLogEntryIsCorruption,
      testCase "an undecodable logged command is reported as corruption" undecodableLogEntryIsCorruption,
      testCase "the log cannot be rewritten" logIsAppendOnly
    ]

goalA, goalB :: GoalId
goalA = Uid (UUID.fromWords64 0 1)
goalB = Uid (UUID.fromWords64 0 2)

namedGoal :: Text -> GoalData
namedGoal name = GoalData {title = name, description = ""}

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

expectPlan :: TenantDb -> IO PlanState
expectPlan tenant = loadPlan tenant >>= either (assertFailure . show) pure

acceptedAreReplayed :: IO ()
acceptedAreReplayed = withTenant $ \tenant -> do
  _ <- executeCommand tenant (SetGoal goalA (namedGoal "a"))
  _ <- executeCommand tenant (SetGoal goalB (namedGoal "b"))
  _ <- executeCommand tenant (AddDependencyEdge (goalA `Blocks` goalB))
  plan <- expectPlan tenant
  Map.keys (goals plan) @?= [goalA, goalB]
  nextGoals plan @?= Set.singleton goalA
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
  loaded <- loadPlan tenant
  loaded @?= Left (ReplayRefused (SequenceNumber 1) "{\"command\":\"setState\",\"state\":\"completed\",\"goal\":\"00000000-0000-0000-0000-000000000001\"}")

undecodableLogEntryIsCorruption :: IO ()
undecodableLogEntryIsCorruption = withTenant $ \tenant -> do
  appendRaw tenant "{\"command\":\"explode\"}"
  loaded <- loadPlan tenant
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
