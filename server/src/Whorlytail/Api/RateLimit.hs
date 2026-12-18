module Whorlytail.Api.RateLimit
  ( Limiter,
    newLimiter,
    trackedKeys,
    Verdict (..),
    attempt,
    refund,
    reset,
    RateLimits (..),
    newRateLimits,
  )
where

import Data.IORef (IORef, atomicModifyIORef', newIORef, readIORef)
import Data.List (sortOn)
import Data.Map.Strict (Map)
import Data.Map.Strict qualified as Map
import Data.Ord (Down (..))
import Data.Time (NominalDiffTime, UTCTime, addUTCTime, diffUTCTime)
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

-- One token's worth of refill time for this limiter
refillOf :: Limiter key -> NominalDiffTime
refillOf limiter = window (limit limiter) / fromIntegral (allowedAttempts (limit limiter))

-- Spends a token of the key's bucket, if it has one. A refused attempt spends nothing.
attempt :: (Ord key) => Limiter key -> UTCTime -> key -> IO Verdict
attempt limiter now key = atomicModifyIORef' (emptyAt limiter) $ \buckets ->
  let spentAt = addUTCTime (refillOf limiter) (max now (Map.findWithDefault now key buckets))
      overdrawn = diffUTCTime spentAt now - window (limit limiter)
   in if overdrawn > 0
        then (buckets, TryAgainIn (ceiling overdrawn))
        else (forget limiter now (Map.insert key spentAt buckets), Allowed)

-- Puts one token back for the key. Used when a log-in that spent a token then succeeded, so only
-- failures count. A key with a full bucket already is left alone.
refund :: (Ord key) => Limiter key -> UTCTime -> key -> IO ()
refund limiter now key = atomicModifyIORef' (emptyAt limiter) $ \buckets ->
  case Map.lookup key buckets of
    Nothing -> (buckets, ())
    Just empty ->
      let restored = addUTCTime (negate (refillOf limiter)) empty
       in if restored <= now
            then (Map.delete key buckets, ())
            else (Map.insert key restored buckets, ())

-- Forgets the key's bucket entirely, as if it had never spent anything. A successful log-in does
-- this for the username (not the client), so earlier wrong guesses against that name are cleared.
reset :: (Ord key) => Limiter key -> key -> IO ()
reset limiter key = atomicModifyIORef' (emptyAt limiter) $ \buckets ->
  (Map.delete key buckets, ())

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
    changePasswordPerAccount :: Limiter Username,
    requestPasswordResetPerClient :: Limiter ClientKey,
    requestPasswordResetPerUsername :: Limiter Username,
    completePasswordResetPerClient :: Limiter ClientKey,
    verifyEmailPerClient :: Limiter ClientKey,
    requestEmailChangePerClient :: Limiter ClientKey,
    requestEmailChangePerAccount :: Limiter Username
  }

newRateLimits :: RateLimitConfig -> IO RateLimits
newRateLimits config =
  RateLimits
    <$> newLimiter (Config.logInPerClient config) tracked
    <*> newLimiter (Config.logInPerUsername config) tracked
    <*> newLimiter (Config.signUpPerClient config) tracked
    <*> newLimiter (Config.changePasswordPerClient config) tracked
    <*> newLimiter (Config.changePasswordPerAccount config) tracked
    <*> newLimiter (Config.requestPasswordResetPerClient config) tracked
    <*> newLimiter (Config.requestPasswordResetPerUsername config) tracked
    <*> newLimiter (Config.completePasswordResetPerClient config) tracked
    <*> newLimiter (Config.verifyEmailPerClient config) tracked
    <*> newLimiter (Config.requestEmailChangePerClient config) tracked
    <*> newLimiter (Config.requestEmailChangePerAccount config) tracked
  where
    tracked = maxTrackedKeys config
