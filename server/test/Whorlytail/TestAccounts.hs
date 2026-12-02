{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.TestAccounts
  ( TestServer (..),
    withTestServer,
    signUp,
    signUpBearer,
    signUpIn,
    testZone,
    zoneNamed,
    issueInvite,
    newPlan,
    planIdFrom,
    openPlan,
  )
where

import Data.Text (Text)
import Data.UUID.Types qualified as UUID
import Data.Word (Word64)
import System.Directory (createDirectory)
import System.FilePath ((</>))
import System.IO.Temp (withSystemTempDirectory)
import Test.Tasty.HUnit (assertFailure)
import Whorlytail.Accounts.Db (AccountsDb, createPlan, insertInvite, openAccountsDb, redeemInvite)
import Whorlytail.Accounts.Invite (inviteCodeHash, newInviteCode)
import Whorlytail.Accounts.Password (hashPassword)
import Whorlytail.Accounts.Session (Session, authenticate, sessionAccount, startSession)
import Whorlytail.Accounts.Types
import Whorlytail.Tenant.Db (PlanDb, withPlanDb)
import Whorlytail.Time.Zone (ZoneName, parseZoneName)

data TestServer = TestServer
  { testAccounts :: AccountsDb,
    testTenantsDir :: FilePath
  }

withTestServer :: (TestServer -> IO a) -> IO a
withTestServer action = withSystemTempDirectory "whorlytail-test" $ \dir -> do
  let tenantsDir = dir </> "tenants"
  createDirectory tenantsDir
  accounts <- openAccountsDb (dir </> "accounts.sqlite") >>= either (assertFailure . show) pure
  action (TestServer accounts tenantsDir)

issueInvite :: TestServer -> IO Text
issueInvite (TestServer db _) = do
  invite <- newInviteCode
  insertInvite db (inviteCodeHash invite)
  let InviteCode code = invite
  pure code

signUp :: TestServer -> Text -> IO Session
signUp server name = snd <$> signUpBearer server name

-- Accounts that do not care about their zone get Berlin, so tests that do care name theirs
testZone :: IO ZoneName
testZone = zoneNamed "Europe/Berlin"

zoneNamed :: Text -> IO ZoneName
zoneNamed name = either (assertFailure . show) pure (parseZoneName name)

signUpBearer :: TestServer -> Text -> IO (Text, Session)
signUpBearer server name = testZone >>= signUpIn server name

signUpIn :: TestServer -> Text -> ZoneName -> IO (Text, Session)
signUpIn (TestServer db _) name zone = do
  invite <- newInviteCode
  insertInvite db (inviteCodeHash invite)
  hashed <- hashPassword (Password "pw") >>= either (assertFailure . show) pure
  accountId <- redeemInvite db (inviteCodeHash invite) (Username name) hashed zone >>= either (assertFailure . show) pure
  token <- startSession db accountId
  session <- authenticate db token >>= maybe (assertFailure "session not found") pure
  let SessionToken raw = token
  pure (raw, session)

planIdFrom :: Word64 -> PlanId
planIdFrom = PlanId . UUID.fromWords64 1

newPlan :: TestServer -> Session -> Word64 -> IO PlanId
newPlan (TestServer db _) session n = do
  let plan = planIdFrom n
  createPlan db (sessionAccount session) plan (PlanName "plan") >>= either (assertFailure . show) pure
  pure plan

openPlan :: TestServer -> Session -> PlanId -> (PlanDb -> IO a) -> IO a
openPlan (TestServer db tenantsDir) session plan action =
  withPlanDb db tenantsDir session plan action >>= either (assertFailure . show) pure
