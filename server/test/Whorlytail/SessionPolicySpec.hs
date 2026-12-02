module Whorlytail.SessionPolicySpec (tests) where

import Data.Time (NominalDiffTime, UTCTime (..), addUTCTime, fromGregorian)
import Hedgehog (Gen, Property, forAll, property, (===))
import Hedgehog.Gen qualified as Gen
import Hedgehog.Range qualified as Range
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (testCase, (@?=))
import Test.Tasty.Hedgehog (testProperty)
import Whorlytail.Accounts.SessionPolicy (SessionPolicy (..), SessionTimes (..), Standing (..), standing)

tests :: TestTree
tests =
  testGroup
    "Session policy"
    [ testCase "an idle session expires exactly at the inactivity timeout" idleBoundary,
      testCase "a session expires exactly at the absolute lifetime, however recently it was used" absoluteBoundary,
      testCase "use is recorded again only once the touch interval has passed" touchBoundary,
      testCase "a clock that is behind the last use changes nothing" clockBehind,
      testProperty "once expired a session stays expired" expiryIsPermanent,
      testProperty "a later use never makes a session more expired" laterUseKeepsAlive,
      testProperty "a session at its absolute lifetime has expired whatever its last use" absoluteLifetimeEnds,
      testProperty "a session used just now and within its lifetime is current" justUsedIsCurrent
    ]

policy :: SessionPolicy
policy = SessionPolicy {inactivityTimeout = 7 * day, absoluteLifetime = 30 * day, touchInterval = hour}

day, hour :: NominalDiffTime
day = 86400
hour = 3600

origin :: UTCTime
origin = UTCTime (fromGregorian 2026 12 2) 0

after :: NominalDiffTime -> UTCTime
after seconds = addUTCTime seconds origin

idleBoundary :: IO ()
idleBoundary = do
  let used = SessionTimes {startedAt = origin, lastSeen = after day}
  standing policy (after (day + 7 * day - 1)) used @?= NeedsTouch
  standing policy (after (day + 7 * day)) used @?= Expired

absoluteBoundary :: IO ()
absoluteBoundary = do
  let busy = SessionTimes {startedAt = origin, lastSeen = after (30 * day - 5)}
  standing policy (after (30 * day - 1)) busy @?= Current
  standing policy (after (30 * day)) busy @?= Expired

touchBoundary :: IO ()
touchBoundary = do
  let used = SessionTimes {startedAt = origin, lastSeen = origin}
  standing policy (after hour) used @?= Current
  standing policy (after (hour + 1)) used @?= NeedsTouch

clockBehind :: IO ()
clockBehind = standing policy origin (SessionTimes {startedAt = after (-10), lastSeen = after 5}) @?= Current

-- Policies as the config would allow: touch interval < inactivity timeout <= absolute lifetime
genPolicy :: Gen SessionPolicy
genPolicy = do
  touch <- Gen.integral (Range.constant 1 1000)
  inactivity <- Gen.integral (Range.constant (touch + 1) 5000)
  absolute <- Gen.integral (Range.constant inactivity 10000)
  pure (SessionPolicy {inactivityTimeout = fromInteger inactivity, absoluteLifetime = fromInteger absolute, touchInterval = fromInteger touch})

-- A session that started and was last used in the past of "now", all in seconds from the origin
genSession :: Gen (SessionTimes, UTCTime)
genSession = do
  started <- Gen.integral (Range.constant 0 20000)
  used <- Gen.integral (Range.constant started 20000)
  now <- Gen.integral (Range.constant used 30000)
  pure (SessionTimes (after (fromInteger started)) (after (fromInteger used)), after (fromInteger now))

expiryIsPermanent :: Property
expiryIsPermanent = property $ do
  chosen <- forAll genPolicy
  (times, now) <- forAll genSession
  later <- forAll (Gen.integral (Range.constant 0 20000))
  let expiredNow = standing chosen now times == Expired
  expiredNow === (expiredNow && standing chosen (addUTCTime (fromInteger later) now) times == Expired)

laterUseKeepsAlive :: Property
laterUseKeepsAlive = property $ do
  chosen <- forAll genPolicy
  (times, now) <- forAll genSession
  extra <- forAll (Gen.integral (Range.constant 0 30000))
  let usedAgain = times {lastSeen = min now (addUTCTime (fromInteger extra) (lastSeen times))}
  case standing chosen now usedAgain of
    Expired -> standing chosen now times === Expired
    _ -> pure ()

absoluteLifetimeEnds :: Property
absoluteLifetimeEnds = property $ do
  chosen <- forAll genPolicy
  (times, _) <- forAll genSession
  overrun <- forAll (Gen.integral (Range.constant 0 5000))
  let now = addUTCTime (absoluteLifetime chosen + fromInteger overrun) (startedAt times)
      usedJustNow = times {lastSeen = max (lastSeen times) now}
  standing chosen now usedJustNow === Expired

justUsedIsCurrent :: Property
justUsedIsCurrent = property $ do
  chosen <- forAll genPolicy
  age <- forAll (Gen.integral (Range.constant 0 (floor (absoluteLifetime chosen) - 1)))
  let now = after 1000000
      times = SessionTimes {startedAt = addUTCTime (negate (fromInteger age)) now, lastSeen = now}
  standing chosen now times === Current
