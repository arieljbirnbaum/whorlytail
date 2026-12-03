{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.DeleteAccountSpec (tests) where

import Control.Exception (IOException, try)
import Data.Either (isLeft)
import Data.Text (Text)
import System.Directory (createDirectory, doesDirectoryExist, listDirectory)
import System.FilePath ((</>))
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Whorlytail.Accounts.Db (deleteAccount, listPlans, lookupCredentials, lookupSession)
import Whorlytail.Accounts.Session (Session, sessionAccount, startSession)
import Whorlytail.Accounts.Token (hashToken)
import Whorlytail.Accounts.Types
import Whorlytail.Tenant.Db (AccountDeletion (..), deletedAccountDir)
import Whorlytail.Tenant.Db qualified as Tenant
import Whorlytail.Tenant.Erasure (TenantDataOutcome (..), restoreDirectory, setDirectoryAside)
import Whorlytail.TestAccounts

tests :: TestTree
tests =
  testGroup
    "Deleting an account"
    [ testCase "the account, its sessions, plans and redeemed invites are gone" everythingOfTheAccountIsGone,
      testCase "other accounts keep everything" otherAccountsAreUntouched,
      testCase "the plan databases are removed with nothing left beside them" planDatabasesAreRemoved,
      testCase "an account that never opened a plan has no plan databases to remove" noPlanDatabases,
      testCase "an unknown name is refused, and names are exact" unknownNames,
      testCase "the name can be signed up again, as a new account with nothing from the old" nameCanBeReused,
      testCase "if the plan databases cannot be set aside, nothing is deleted" nothingHappensIfSettingAsideFails,
      testCase "the database part rolls back when what runs inside the transaction fails" rollsBackWhenCallbackFails,
      testCase "plan databases set aside can be put back" setAsideCanBeRestored
    ]

-- A second session for an account that already has one from signing up
moreSession :: TestServer -> Session -> IO SessionToken
moreSession server session = do
  now <- testClock server
  startSession (testAccounts server) testPolicy now (sessionAccount session)

lookupByToken :: TestServer -> SessionToken -> IO Bool
lookupByToken server (SessionToken token) = maybe False (const True) <$> lookupSession (testAccounts server) (hashToken token)

delete :: TestServer -> Text -> IO (Either DeleteAccountRejection AccountDeletion)
delete server name = Tenant.deleteAccount (testAccounts server) (testTenantsDir server) (Username name)

deletion :: Either DeleteAccountRejection AccountDeletion -> IO AccountDeletion
deletion = either (assertFailure . show) pure

tenantDirOf :: TestServer -> Session -> FilePath
tenantDirOf server session = let AccountId accountId = sessionAccount session in testTenantsDir server </> show accountId

hasAccount :: TestServer -> Text -> IO Bool
hasAccount server name = maybe False (const True) <$> lookupCredentials (testAccounts server) (Username name)

everythingOfTheAccountIsGone :: IO ()
everythingOfTheAccountIsGone = withTestServer $ \server -> do
  (firstToken, session) <- signUpBearer server "ada"
  secondToken <- moreSession server session
  _ <- newPlan server session 1
  _ <- newPlan server session 2
  deleted <- delete server "ada" >>= deletion
  rowsDeleted deleted @?= RowsDeleted {sessionsDeleted = 2, plansDeleted = 2, invitesDeleted = 1}
  hasAccount server "ada" >>= assertBool "the account should be gone" . not
  lookupByToken server (SessionToken firstToken) >>= assertBool "the first session should be gone" . not
  lookupByToken server secondToken >>= assertBool "the second session should be gone" . not
  listPlans (testAccounts server) (sessionAccount session) >>= (@?= [])

otherAccountsAreUntouched :: IO ()
otherAccountsAreUntouched = withTestServer $ \server -> do
  (_, ada) <- signUpBearer server "ada"
  (bobToken, bob) <- signUpBearer server "bob"
  adaPlan <- newPlan server ada 1
  bobPlan <- newPlan server bob 2
  openPlan server ada adaPlan (const (pure ()))
  openPlan server bob bobPlan (const (pure ()))
  _ <- delete server "ada" >>= deletion
  hasAccount server "bob" >>= assertBool "bob should still exist"
  lookupByToken server (SessionToken bobToken) >>= assertBool "bob's session should remain"
  fmap summaryId <$> listPlans (testAccounts server) (sessionAccount bob) >>= (@?= [bobPlan])
  doesDirectoryExist (tenantDirOf server bob) >>= assertBool "bob's plan databases should remain"

planDatabasesAreRemoved :: IO ()
planDatabasesAreRemoved = withTestServer $ \server -> do
  (_, session) <- signUpBearer server "ada"
  plan <- newPlan server session 1
  openPlan server session plan (const (pure ()))
  doesDirectoryExist (tenantDirOf server session) >>= assertBool "the plan database should exist before"
  deleted <- delete server "ada" >>= deletion
  tenantData deleted @?= TenantDataRemoved
  listDirectory (testTenantsDir server) >>= (@?= [])

noPlanDatabases :: IO ()
noPlanDatabases = withTestServer $ \server -> do
  (_, session) <- signUpBearer server "ada"
  _ <- newPlan server session 1
  deleted <- delete server "ada" >>= deletion
  tenantData deleted @?= NoTenantData

unknownNames :: IO ()
unknownNames = withTestServer $ \server -> do
  _ <- signUpBearer server "ada"
  refused <- delete server "nobody"
  either id (const NoSuchAccount) refused @?= NoSuchAccount
  assertBool "an unknown name is refused" (isLeft refused)
  delete server "Ada" >>= assertBool "a name in other case is another name" . isLeft
  hasAccount server "ada" >>= assertBool "ada should still exist"

nameCanBeReused :: IO ()
nameCanBeReused = withTestServer $ \server -> do
  (_, session) <- signUpBearer server "ada"
  plan <- newPlan server session 1
  openPlan server session plan (const (pure ()))
  _ <- delete server "ada" >>= deletion
  (_, again) <- signUpBearer server "ada"
  listPlans (testAccounts server) (sessionAccount again) >>= (@?= [])
  doesDirectoryExist (tenantDirOf server again) >>= assertBool "the new account starts with no plan databases" . not

nothingHappensIfSettingAsideFails :: IO ()
nothingHappensIfSettingAsideFails = withTestServer $ \server -> do
  (token, session) <- signUpBearer server "ada"
  plan <- newPlan server session 1
  openPlan server session plan (const (pure ()))
  -- Something is in the way of the rename
  let inTheWay = deletedAccountDir (testTenantsDir server) (sessionAccount session)
  createDirectory inTheWay
  writeFile (inTheWay </> "leftover") "x"
  failed <- try (delete server "ada") :: IO (Either IOException (Either DeleteAccountRejection AccountDeletion))
  assertBool "deleting should have failed" (isLeft failed)
  hasAccount server "ada" >>= assertBool "the account should still exist"
  lookupByToken server (SessionToken token) >>= assertBool "its session should still exist"
  fmap summaryId <$> listPlans (testAccounts server) (sessionAccount session) >>= (@?= [plan])
  doesDirectoryExist (tenantDirOf server session) >>= assertBool "its plan databases should still exist"

rollsBackWhenCallbackFails :: IO ()
rollsBackWhenCallbackFails = withTestServer $ \server -> do
  (token, session) <- signUpBearer server "ada"
  _ <- newPlan server session 1
  failed <- try (deleteAccount (testAccounts server) (Username "ada") (\_ -> ioError (userError "the plan databases could not be moved"))) :: IO (Either IOException (Either DeleteAccountRejection (RowsDeleted, ())))
  assertBool "deleting should have failed" (isLeft failed)
  hasAccount server "ada" >>= assertBool "the account should still exist"
  lookupByToken server (SessionToken token) >>= assertBool "its session should still exist"
  length <$> listPlans (testAccounts server) (sessionAccount session) >>= (@?= 1)

setAsideCanBeRestored :: IO ()
setAsideCanBeRestored = withTestServer $ \server -> do
  (_, session) <- signUpBearer server "ada"
  plan <- newPlan server session 1
  openPlan server session plan (const (pure ()))
  setAside <- setDirectoryAside (tenantDirOf server session) (deletedAccountDir (testTenantsDir server) (sessionAccount session))
  doesDirectoryExist (tenantDirOf server session) >>= assertBool "the plan databases should be set aside" . not
  restoreDirectory setAside
  doesDirectoryExist (tenantDirOf server session) >>= assertBool "the plan databases should be back"
