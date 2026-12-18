{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.TestAccounts
  ( TestServer (..),
    testPolicy,
    testStart,
    advanceClock,
    testClock,
    generousLimits,
    testEnv,
    refusalReportInterval,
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

import Data.IORef (IORef, atomicModifyIORef', newIORef, readIORef)
import Data.Text (Text)
import Data.Time (NominalDiffTime, UTCTime (..), addUTCTime, fromGregorian)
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
import Whorlytail.Accounts.PasswordHasher (HashingLimits (..), PasswordHasher, newPasswordHasher)
import Whorlytail.Accounts.SessionPolicy (SessionPolicy (..))
import Whorlytail.Accounts.Types
import Whorlytail.Api.Handlers (Env (..))
import Whorlytail.Api.RateLimit (RateLimits, newRateLimits)
import Whorlytail.Api.Refusals (RefusalLog, newRefusalLog)
import Whorlytail.Config
  ( AllowedOrigins (..),
    MailDelivery (..),
    MailFileSettings (..),
    RateLimit (..),
    RateLimitConfig (..),
    ServerName (..),
  )
import Whorlytail.Mail (MailIdentity (..), Mailer (..), OutboundMessage)
import Whorlytail.Tenant.Db (PlanDb, withPlanDb)
import Whorlytail.Time.Zone (ZoneName, parseZoneName)

data TestServer = TestServer
  { testAccounts :: AccountsDb,
    testTenantsDir :: FilePath,
    -- The time the server sees. It stands still until a test moves it.
    testTime :: IORef UTCTime,
    testHasher :: PasswordHasher,
    -- So many allowed that no test meets them; tests of the limits make their own
    testLimits :: RateLimits,
    testRefusals :: RefusalLog,
    -- The lines the server wrote about refused requests, oldest first
    testRefusalLines :: IORef [Text],
    testMailSink :: IORef [OutboundMessage]
  }

generousLimits :: RateLimitConfig
generousLimits =
  RateLimitConfig
    { logInPerClient = plenty,
      logInPerUsername = plenty,
      signUpPerClient = plenty,
      changePasswordPerClient = plenty,
      changePasswordPerAccount = plenty,
      requestPasswordResetPerClient = plenty,
      requestPasswordResetPerUsername = plenty,
      completePasswordResetPerClient = plenty,
      verifyEmailPerClient = plenty,
      requestEmailChangePerClient = plenty,
      requestEmailChangePerAccount = plenty,
      maxTrackedKeys = 1000
    }
  where
    plenty = RateLimit {allowedAttempts = 100000, window = 3600}

testMailSettings :: MailFileSettings
testMailSettings =
  MailFileSettings
    { mailFromAddress = Email "noreply@whorlytail.test",
      mailFromName = "Whorlytail",
      mailAppOrigin = "https://whorlytail.test",
      emailVerificationLifetime = 86400,
      passwordResetLifetime = 3600,
      mailDelivery = MailDeliveryLog
    }

testMailIdentity :: MailIdentity
testMailIdentity =
  MailIdentity
    { identityFromAddress = mailFromAddress testMailSettings,
      identityFromName = mailFromName testMailSettings,
      identityAppOrigin = mailAppOrigin testMailSettings
    }

-- The server as the tests mean to call it, with this server's database, clock and a hasher
testEnv :: TestServer -> AllowedOrigins -> Env
testEnv testServer origins =
  Env
    { accountsDb = testAccounts testServer,
      tenantsDir = testTenantsDir testServer,
      serverName = ServerName "whorlytail.test",
      allowedOrigins = origins,
      sessionPolicy = testPolicy,
      passwordHasher = testHasher testServer,
      rateLimits = testLimits testServer,
      refusals = testRefusals testServer,
      mailer =
        Mailer
          { sendMail = \message ->
              atomicModifyIORef' (testMailSink testServer) (\earlier -> (earlier <> [message], ()))
          },
      mailIdentity = testMailIdentity,
      mailSettings = testMailSettings,
      clock = testClock testServer
    }

-- How often the test server writes its counts of refused requests
refusalReportInterval :: NominalDiffTime
refusalReportInterval = 60

-- As in the committed config
testPolicy :: SessionPolicy
testPolicy =
  SessionPolicy
    { inactivityTimeout = 7 * 86400,
      absoluteLifetime = 30 * 86400,
      touchInterval = 3600
    }

testStart :: UTCTime
testStart = UTCTime (fromGregorian 2026 12 2) 0

testClock :: TestServer -> IO UTCTime
testClock = readIORef . testTime

advanceClock :: TestServer -> NominalDiffTime -> IO ()
advanceClock server by = atomicModifyIORef' (testTime server) (\now -> (addUTCTime by now, ()))

withTestServer :: (TestServer -> IO a) -> IO a
withTestServer action = withSystemTempDirectory "whorlytail-test" $ \dir -> do
  let tenantsDir = dir </> "tenants"
  createDirectory tenantsDir
  accounts <- openAccountsDb (dir </> "accounts.sqlite") >>= either (assertFailure . show) pure
  time <- newIORef testStart
  hasher <- newPasswordHasher HashingLimits {maxConcurrent = 2, maxQueued = 8} >>= either (assertFailure . show) pure
  limits <- newRateLimits generousLimits
  written <- newIORef []
  mail <- newIORef []
  refusalLog <- newRefusalLog (\line -> atomicModifyIORef' written (\earlier -> (earlier <> [line], ()))) refusalReportInterval testStart
  action (TestServer accounts tenantsDir time hasher limits refusalLog written mail)

issueInvite :: TestServer -> IO Text
issueInvite server = do
  let db = testAccounts server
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
signUpIn server name zone = do
  let db = testAccounts server
  now <- testClock server
  invite <- newInviteCode
  insertInvite db (inviteCodeHash invite)
  hashed <- hashPassword (Password "pw") >>= either (assertFailure . show) pure
  accountId <- redeemInvite db (inviteCodeHash invite) (Username name) hashed zone >>= either (assertFailure . show) pure
  token <- startSession db testPolicy now accountId
  session <- authenticate db testPolicy now token >>= either (assertFailure . show) pure
  let SessionToken raw = token
  pure (raw, session)

planIdFrom :: Word64 -> PlanId
planIdFrom = PlanId . UUID.fromWords64 1

newPlan :: TestServer -> Session -> Word64 -> IO PlanId
newPlan server session n = do
  let db = testAccounts server
  let plan = planIdFrom n
  createPlan db (sessionAccount session) plan (PlanName "plan") >>= either (assertFailure . show) pure
  pure plan

openPlan :: TestServer -> Session -> PlanId -> (PlanDb -> IO a) -> IO a
openPlan server session plan action =
  withPlanDb (testAccounts server) (testTenantsDir server) session plan action >>= either (assertFailure . show) pure
