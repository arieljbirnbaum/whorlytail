{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.PlansSpec (tests) where

import Data.Map.Strict qualified as Map
import Data.UUID.Types qualified as UUID
import System.Directory (listDirectory)
import System.FilePath ((</>))
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertFailure, testCase, (@?=))
import Whorlytail.Accounts.Db (WorkingResult (..), commitWorkingCommand, createPlan, deletePlanOn, listPlans, listPlansAt, renamePlan)
import Whorlytail.Accounts.Session (sessionAccount)
import Whorlytail.Accounts.Types
import Whorlytail.Backlog
import Whorlytail.BacklogCommand (BacklogCommand (..))
import Whorlytail.Plan (planBacklog)
import Whorlytail.Tenant.BacklogStore (LoadedPlan (..), executeCommand, loadPlan)
import Whorlytail.Tenant.Db (PlanDb, PlanOpenError (..), removeDeletedPlans, withPlanDb)
import Whorlytail.TestAccounts

tests :: TestTree
tests =
  testGroup
    "Plans"
    [ testCase "a tester's plans hold separate backlogs" plansAreIsolated,
      testCase "another tester cannot open a plan" foreignPlanCannotBeOpened,
      testCase "another tester cannot claim or rename a plan" foreignPlanCannotBeChanged,
      testCase "creating a plan again with the same name is accepted" createPlanIsRetryable,
      testCase "plans are listed per tester" plansAreListedPerTester,
      testCase "a plan created again under a deleted id starts empty" deletedPlanFilesAreNotReused
    ]

goalA, goalB :: GoalId
goalA = Uid (UUID.fromWords64 0 1)
goalB = Uid (UUID.fromWords64 0 2)

goalIds :: PlanDb -> IO [GoalId]
goalIds planDb = loadPlan planDb >>= either (assertFailure . show) (pure . Map.keys . goals . planBacklog . loadedPlan)

plansAreIsolated :: IO ()
plansAreIsolated = withTestServer $ \testServer -> do
  ada <- signUp testServer "ada"
  first <- newPlan testServer ada 1
  second <- newPlan testServer ada 2
  _ <- openPlan testServer ada first $ \planDb -> executeCommand planDb "a" 0 (SetGoal goalA (GoalPayload "a" ""))
  _ <- openPlan testServer ada second $ \planDb -> executeCommand planDb "b" 0 (SetGoal goalB (GoalPayload "b" ""))
  openPlan testServer ada first goalIds >>= (@?= [goalA])
  openPlan testServer ada second goalIds >>= (@?= [goalB])

foreignPlanCannotBeOpened :: IO ()
foreignPlanCannotBeOpened = withTestServer $ \testServer -> do
  ada <- signUp testServer "ada"
  bob <- signUp testServer "bob"
  plan <- newPlan testServer ada 1
  opened <- withPlanDb (testAccounts testServer) (testTenantsDir testServer) bob plan (const (pure ()))
  opened @?= Left (PlanNotFound plan)

foreignPlanCannotBeChanged :: IO ()
foreignPlanCannotBeChanged = withTestServer $ \testServer -> do
  ada <- signUp testServer "ada"
  bob <- signUp testServer "bob"
  plan <- newPlan testServer ada 1
  createPlan (testAccounts testServer) (sessionAccount bob) plan (PlanName "mine") >>= (@?= Left PlanIdTaken)
  renamePlan (testAccounts testServer) (sessionAccount bob) plan (PlanName "mine") >>= (@?= Left UnknownPlan)
  listPlans (testAccounts testServer) (sessionAccount ada) >>= (@?= [PlanName "plan"]) . map summaryName

createPlanIsRetryable :: IO ()
createPlanIsRetryable = withTestServer $ \testServer -> do
  ada <- signUp testServer "ada"
  plan <- newPlan testServer ada 1
  createPlan (testAccounts testServer) (sessionAccount ada) plan (PlanName "plan") >>= (@?= Right ())
  createPlan (testAccounts testServer) (sessionAccount ada) plan (PlanName "other") >>= (@?= Left PlanIdTaken)

plansAreListedPerTester :: IO ()
plansAreListedPerTester = withTestServer $ \testServer -> do
  ada <- signUp testServer "ada"
  bob <- signUp testServer "bob"
  first <- newPlan testServer ada 1
  second <- newPlan testServer ada 2
  third <- newPlan testServer bob 3
  renamePlan (testAccounts testServer) (sessionAccount ada) second (PlanName "renamed") >>= (@?= Right ())
  listPlans (testAccounts testServer) (sessionAccount ada) >>= (@?= [(first, PlanName "plan"), (second, PlanName "renamed")]) . map summaryParts
  listPlans (testAccounts testServer) (sessionAccount bob) >>= (@?= [(third, PlanName "plan")]) . map summaryParts
  where
    summaryParts summary = (summaryId summary, summaryName summary)

deletedPlanFilesAreNotReused :: IO ()
deletedPlanFilesAreNotReused = withTestServer $ \testServer -> do
  ada <- signUp testServer "ada"
  let accounts = testAccounts testServer
      owner@(AccountId accountId) = sessionAccount ada
      files = listDirectory (testTenantsDir testServer </> show accountId)
  plan <- newPlan testServer ada 1
  kept <- newPlan testServer ada 2
  _ <- openPlan testServer ada plan $ \planDb -> executeCommand planDb "a" 0 (SetGoal goalA (GoalPayload "a" ""))
  openPlan testServer ada kept (const (pure ()))
  (revision, _) <- listPlansAt accounts owner
  deleted <- commitWorkingCommand accounts owner "delete" revision (\conn -> deletePlanOn conn owner plan)
  deleted @?= WorkingDone (revision + 1)
  createPlan accounts owner plan (PlanName "plan") >>= (@?= Right ())
  openPlan testServer ada plan goalIds >>= (@?= [])
  length <$> files >>= (@?= 3)
  removeDeletedPlans accounts (testTenantsDir testServer) owner
  length <$> files >>= (@?= 2)
