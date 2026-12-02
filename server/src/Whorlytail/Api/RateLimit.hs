module Whorlytail.Api.RateLimit
  ( Limiter,
    newLimiter,
    trackedKeys,
    Verdict (..),
    attempt,
    RateLimits (..),
    newRateLimits,
  )
where

import Data.IORef (IORef, atomicModifyIORef', newIORef, readIORef)
import Data.List (sortOn)
import Data.Map.Strict (Map)
import Data.Map.Strict qualified as Map
import Data.Ord (Down (..))
import Data.Time (UTCTime, addUTCTime, diffUTCTime)
import Whorlytail.Accounts.Types (Username)
import Whorlytail.Api.ClientAddress (ClientKey)
import Whorlytail.Config (RateLimit (..), RateLimitConfig (maxTrackedKeys))
import Whorlytail.Config qualified as Config

-- A token bucket, kept as one time per key: when the bucket would be empty again if nothing else
-- came (the generic cell rate algorithm). A bucket holds allowedAttempts tokens and gets one back
-- every window / allowedAttempts, so a key may try that many times at once and then steadily at that rate.
data Limiter key = Limiter
  { limit :: RateLimit,
    maxKeys :: Int,
    emptyAt :: IORef (Map key UTCTime)
  }

newLimiter :: RateLimit -> Int -> IO (Limiter key)
newLimiter rateLimit keys = Limiter rateLimit keys <$> newIORef Map.empty

-- How many keys the limiter remembers
trackedKeys :: Limiter key -> IO Int
trackedKeys = fmap Map.size . readIORef . emptyAt

data Verdict
  = Allowed
  | -- Whole seconds until the key may try again
    TryAgainIn Int
  deriving (Eq, Show)

-- Spends a token of the key's bucket, if it has one. A refused attempt spends nothing.
attempt :: (Ord key) => Limiter key -> UTCTime -> key -> IO Verdict
attempt limiter now key = atomicModifyIORef' (emptyAt limiter) $ \buckets ->
  let spentAt = addUTCTime refill (max now (Map.findWithDefault now key buckets))
      overdrawn = diffUTCTime spentAt now - window (limit limiter)
   in if overdrawn > 0
        then (buckets, TryAgainIn (ceiling overdrawn))
        else (forget limiter now (Map.insert key spentAt buckets), Allowed)
  where
    refill = window (limit limiter) / fromIntegral (allowedAttempts (limit limiter))

-- A bucket that has filled up again is the same as no bucket. If there are still too many keys,
-- the ones closest to filling up are forgotten first, down to half the maximum so that
-- this does not happen on every attempt.
forget :: (Ord key) => Limiter key -> UTCTime -> Map key UTCTime -> Map key UTCTime
forget limiter now buckets
  | Map.size buckets <= maxKeys limiter = buckets
  | Map.size active <= maxKeys limiter = active
  | otherwise = Map.fromList (take (maxKeys limiter `div` 2) (sortOn (Down . snd) (Map.toList active)))
  where
    active = Map.filter (> now) buckets

-- The limits on the requests that guess passwords or invite codes. A client is limited first; what the
-- request acts on is only counted for clients that were let through, so one client cannot use up
-- another account's allowance faster than its own.
data RateLimits = RateLimits
  { logInPerClient :: Limiter ClientKey,
    logInPerUsername :: Limiter Username,
    signUpPerClient :: Limiter ClientKey,
    changePasswordPerClient :: Limiter ClientKey,
    changePasswordPerAccount :: Limiter Username
  }

newRateLimits :: RateLimitConfig -> IO RateLimits
newRateLimits config =
  RateLimits
    <$> newLimiter (Config.logInPerClient config) tracked
    <*> newLimiter (Config.logInPerUsername config) tracked
    <*> newLimiter (Config.signUpPerClient config) tracked
    <*> newLimiter (Config.changePasswordPerClient config) tracked
    <*> newLimiter (Config.changePasswordPerAccount config) tracked
  where
    tracked = maxTrackedKeys config
