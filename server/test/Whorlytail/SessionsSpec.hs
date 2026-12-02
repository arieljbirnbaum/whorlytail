{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.SessionsSpec (tests) where

import Control.Monad (forM_)
import Data.Maybe (isNothing)
import Data.Text qualified as Text
import Data.Time (NominalDiffTime, addUTCTime)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Whorlytail.Accounts.Db (deleteExpiredSessions, insertSession, lookupSession, touchSession)
import Whorlytail.Accounts.Session (Session, SessionFailure (..), authenticate, sessionAccount, startSession)
import Whorlytail.Accounts.SessionPolicy (SessionTimes (..), Standing (..), standing)
import Whorlytail.Accounts.Token (hashToken)
import Whorlytail.Accounts.Types (AccountId, SessionToken (..), TokenHash)
import Whorlytail.TestAccounts

tests :: TestTree
tests =
  testGroup
    "Sessions"
    [ testCase "a new session authenticates, and a token never issued is unknown" newSession,
      testCase "use within the touch interval writes nothing; after it, the last use moves forward" touchesAreThrottled,
      testCase "an idle session expires after the inactivity timeout" idleExpiry,
      testCase "regular use keeps a session alive until its absolute lifetime" slidingUntilAbsoluteLifetime,
      testCase "an expired session stays expired, and is distinct from an unknown one" expiredIsTyped,
      testCase "starting a session sweeps exactly the expired ones" sweepRemovesExpired,
      testCase "the sweep removes what standing calls expired, and nothing else" sweepAgreesWithStanding
    ]

hashOf :: SessionToken -> TokenHash
hashOf (SessionToken token) = hashToken token

timesOf :: TestServer -> SessionToken -> IO (Maybe SessionTimes)
timesOf server token = fmap (\(_, _, _, times) -> times) <$> lookupSession (testAccounts server) (hashOf token)

-- The account the helpers sign up, and its first session's token
setup :: TestServer -> IO (AccountId, SessionToken)
setup server = do
  (raw, session) <- signUpBearer server "ada"
  pure (sessionAccount session, SessionToken raw)

check :: TestServer -> SessionToken -> IO (Either SessionFailure Session)
check server token = do
  now <- testClock server
  authenticate (testAccounts server) testPolicy now token

assertCurrent :: TestServer -> SessionToken -> IO ()
assertCurrent server token = check server token >>= either (assertFailure . ("expected a current session: " <>) . show) (const (pure ()))

assertFailsWith :: SessionFailure -> TestServer -> SessionToken -> IO ()
assertFailsWith expected server token = do
  checked <- check server token
  case checked of
    Left failure -> failure @?= expected
    Right _ -> assertFailure "the session should have failed"

newSession :: IO ()
newSession = withTestServer $ \server -> do
  (_, token) <- setup server
  assertCurrent server token
  assertFailsWith SessionUnknown server (SessionToken "never-issued")

touchesAreThrottled :: IO ()
touchesAreThrottled = withTestServer $ \server -> do
  (_, token) <- setup server
  advanceClock server 1800
  assertCurrent server token
  fmap lastSeen <$> timesOf server token >>= (@?= Just testStart)
  advanceClock server 1800
  assertCurrent server token
  fmap lastSeen <$> timesOf server token >>= (@?= Just testStart)
  advanceClock server 1
  assertCurrent server token
  now <- testClock server
  fmap lastSeen <$> timesOf server token >>= (@?= Just now)
  fmap startedAt <$> timesOf server token >>= (@?= Just testStart)

idleExpiry :: IO ()
idleExpiry = withTestServer $ \server -> do
  (_, token) <- setup server
  advanceClock server (7 * day - 1)
  assertCurrent server token
  -- The use above was recorded, so the week starts again from it
  advanceClock server (7 * day - 1)
  assertCurrent server token
  advanceClock server (7 * day)
  assertFailsWith SessionExpired server token

slidingUntilAbsoluteLifetime :: IO ()
slidingUntilAbsoluteLifetime = withTestServer $ \server -> do
  (_, token) <- setup server
  forM_ [1 .. 5 :: Int] $ \_ -> do
    advanceClock server (5 * day)
    assertCurrent server token
  -- Five uses, five days apart, is day 25
  advanceClock server (5 * day - 1)
  assertCurrent server token
  advanceClock server 1
  assertFailsWith SessionExpired server token

expiredIsTyped :: IO ()
expiredIsTyped = withTestServer $ \server -> do
  (_, token) <- setup server
  advanceClock server (8 * day)
  assertFailsWith SessionExpired server token
  assertFailsWith SessionExpired server token
  assertFailsWith SessionUnknown server (SessionToken "never-issued")

sweepRemovesExpired :: IO ()
sweepRemovesExpired = withTestServer $ \server -> do
  (account, old) <- setup server
  advanceClock server (6 * day)
  recent <- startAt server account
  advanceClock server (2 * day)
  -- old is 8 days idle, recent 2
  assertFailsWith SessionExpired server old
  fresh <- startAt server account
  assertFailsWith SessionUnknown server old
  assertCurrent server recent
  assertCurrent server fresh
  where
    startAt server account = do
      now <- testClock server
      startSession (testAccounts server) testPolicy now account

-- Sessions of many ages and uses, swept at one moment
sweepAgreesWithStanding :: IO ()
sweepAgreesWithStanding = withTestServer $ \server -> do
  (account, _) <- setup server
  let db = testAccounts server
      now = addUTCTime (40 * day) testStart
      ages = [0, 1 * hour, 6 * day, 7 * day - 1, 7 * day, 7 * day + 1, 20 * day, 29 * day, 30 * day - 1, 30 * day, 39 * day]
      seen = [0, 5 * day, 10 * day, 33 * day, 39 * day, 40 * day]
  cases <- sequence
    [ do
        let token = SessionToken (Text.pack ("session-" <> show started <> "-" <> show used))
            startedAt' = addUTCTime (negate started) now
            usedAt = addUTCTime (negate used) now
        insertSession db (hashOf token) account startedAt'
        touchSession db (hashOf token) usedAt
        pure (token, SessionTimes startedAt' usedAt)
    | started <- ages,
      used <- seen,
      used <= started
    ]
  deleteExpiredSessions db testPolicy now
  forM_ cases $ \(token, times) -> do
    remaining <- timesOf server token
    let expired = standing testPolicy now times == Expired
    assertBool (show times <> ": swept exactly when expired") (isNothing remaining == expired)

day, hour :: NominalDiffTime
day = 86400
hour = 3600
