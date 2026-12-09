module Whorlytail.RateLimitSpec (tests) where

import Control.Monad (forM_)
import Data.Time (NominalDiffTime, UTCTime (..), addUTCTime, fromGregorian)
import Hedgehog (Property, evalIO, forAll, property, (===))
import Hedgehog.Gen qualified as Gen
import Hedgehog.Range qualified as Range
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (testCase, (@?=))
import Test.Tasty.Hedgehog (testProperty)
import Whorlytail.Api.RateLimit (Limiter, Verdict (..), attempt, newLimiter, refund, reset, trackedKeys)
import Whorlytail.Config (RateLimit (..))

tests :: TestTree
tests =
  testGroup
    "Rate limiting"
    [ testCase "a key may try as often as allowed at once, then is told how long to wait" burstThenWait,
      testCase "a refused attempt spends nothing" refusalIsFree,
      testCase "keys are limited separately" keysAreSeparate,
      testCase "refunding puts one token back" refundRestoresToken,
      testCase "reset forgets the key's bucket" resetClearsBucket,
      testCase "a limiter remembers at most its maximum number of keys" memoryIsBounded,
      testCase "a key that has filled up again is forgotten" idleKeysAreForgotten,
      testProperty "the verdicts are those of a token bucket" matchesTokenBucket
    ]

origin :: UTCTime
origin = UTCTime (fromGregorian 2026 12 2) 0

at :: NominalDiffTime -> UTCTime
at seconds = addUTCTime seconds origin

-- Two attempts per ten minutes: a token back every 300 seconds
twoPerTenMinutes :: IO (Limiter Int)
twoPerTenMinutes = newLimiter RateLimit {allowedAttempts = 2, window = 600} 100

burstThenWait :: IO ()
burstThenWait = do
  limiter <- twoPerTenMinutes
  attempt limiter (at 0) 1 >>= (@?= Allowed)
  attempt limiter (at 0) 1 >>= (@?= Allowed)
  attempt limiter (at 0) 1 >>= (@?= TryAgainIn 300)
  attempt limiter (at 1) 1 >>= (@?= TryAgainIn 299)
  attempt limiter (at 299) 1 >>= (@?= TryAgainIn 1)
  attempt limiter (at 300) 1 >>= (@?= Allowed)
  -- One token came back, and it is spent
  attempt limiter (at 300) 1 >>= (@?= TryAgainIn 300)
  attempt limiter (at 600) 1 >>= (@?= Allowed)
  -- Waiting the whole window gives the whole burst again
  attempt limiter (at 1200) 1 >>= (@?= Allowed)
  attempt limiter (at 1200) 1 >>= (@?= Allowed)
  attempt limiter (at 1200) 1 >>= (@?= TryAgainIn 300)

refusalIsFree :: IO ()
refusalIsFree = do
  limiter <- twoPerTenMinutes
  forM_ [1 .. 2 :: Int] (const (attempt limiter (at 0) 1))
  -- Hammering a limit does not push the wait further out
  forM_ [1 .. 50 :: Int] (const (attempt limiter (at 10) 1 >>= (@?= TryAgainIn 290)))
  attempt limiter (at 300) 1 >>= (@?= Allowed)

keysAreSeparate :: IO ()
keysAreSeparate = do
  limiter <- twoPerTenMinutes
  forM_ [1 .. 2 :: Int] (const (attempt limiter (at 0) 1))
  attempt limiter (at 0) 1 >>= (@?= TryAgainIn 300)
  attempt limiter (at 0) 2 >>= (@?= Allowed)

refundRestoresToken :: IO ()
refundRestoresToken = do
  limiter <- twoPerTenMinutes
  attempt limiter (at 0) 1 >>= (@?= Allowed)
  attempt limiter (at 0) 1 >>= (@?= Allowed)
  attempt limiter (at 0) 1 >>= (@?= TryAgainIn 300)
  refund limiter (at 0) 1
  attempt limiter (at 0) 1 >>= (@?= Allowed)
  attempt limiter (at 0) 1 >>= (@?= TryAgainIn 300)

resetClearsBucket :: IO ()
resetClearsBucket = do
  limiter <- twoPerTenMinutes
  attempt limiter (at 0) 1 >>= (@?= Allowed)
  attempt limiter (at 0) 1 >>= (@?= Allowed)
  reset limiter 1
  trackedKeys limiter >>= (@?= 0)
  attempt limiter (at 0) 1 >>= (@?= Allowed)
  attempt limiter (at 0) 1 >>= (@?= Allowed)

memoryIsBounded :: IO ()
memoryIsBounded = do
  limiter <- newLimiter RateLimit {allowedAttempts = 2, window = 600} 100
  forM_ [1 .. 5000 :: Int] $ \key -> do
    _ <- attempt limiter (at 0) key
    kept <- trackedKeys limiter
    kept <= 100 @?= True
  -- Dropping keys never costs a limit that is still in force for the keys that are kept
  attempt limiter (at 0) 5000 >>= (@?= Allowed)

idleKeysAreForgotten :: IO ()
idleKeysAreForgotten = do
  limiter <- newLimiter RateLimit {allowedAttempts = 2, window = 600} 100
  forM_ [1 .. 100 :: Int] (\key -> attempt limiter (at 0) key)
  trackedKeys limiter >>= (@?= 100)
  -- A day on, every bucket is full again, so the next key makes the others unnecessary
  forM_ [101 .. 150 :: Int] (\key -> attempt limiter (at 86400) key)
  trackedKeys limiter >>= (@?= 50)

-- A token bucket in exact arithmetic, as the oracle: it starts full, holds `attempts` tokens at most
-- and gets one back every window / attempts
tokenBucket :: Int -> Rational -> [Rational] -> [Verdict]
tokenBucket attempts window = reverse . snd . foldl step ((fromIntegral attempts, 0), [])
  where
    refillEvery = window / fromIntegral attempts
    step ((tokens, previous), verdicts) now =
      let available = min (fromIntegral attempts) (tokens + (now - previous) / refillEvery)
       in if available >= 1
            then ((available - 1, now), Allowed : verdicts)
            else ((available, now), TryAgainIn (ceiling ((1 - available) * refillEvery)) : verdicts)

matchesTokenBucket :: Property
matchesTokenBucket = property $ do
  attempts <- forAll (Gen.int (Range.constant 1 6))
  -- A whole number of seconds per token, so that the arithmetic is exact
  secondsPerToken <- forAll (Gen.int (Range.constant 1 200))
  gaps <- forAll (Gen.list (Range.constant 1 60) (Gen.int (Range.constant 0 400)))
  let times = scanl1 (+) gaps
      windowSeconds = attempts * secondsPerToken
  limiter <- evalIO (newLimiter RateLimit {allowedAttempts = attempts, window = fromIntegral windowSeconds} 1000 :: IO (Limiter ()))
  actual <- evalIO (mapM (\time -> attempt limiter (at (fromIntegral time)) ()) times)
  actual === tokenBucket attempts (fromIntegral windowSeconds) (map fromIntegral times)
