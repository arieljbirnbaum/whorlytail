module Whorlytail.Accounts.SessionPolicy
  ( SessionPolicy (..),
    SessionTimes (..),
    Standing (..),
    standing,
    ExpiryCutoffs (..),
    expiryCutoffs,
  )
where

import Data.Time (NominalDiffTime, UTCTime, addUTCTime)

-- How long a session lives. The values come from the config file, which checks them
-- (Config.SessionConfig); nothing here assumes they are sensible.
data SessionPolicy = SessionPolicy
  { -- A session unused for this long has expired
    inactivityTimeout :: NominalDiffTime,
    -- A session older than this has expired however busy it was
    absoluteLifetime :: NominalDiffTime,
    -- Use of a session is recorded only when the last record is older than this,
    -- so a busy session costs one write per interval and not one per request
    touchInterval :: NominalDiffTime
  }
  deriving (Eq, Show)

data SessionTimes = SessionTimes
  { startedAt :: UTCTime,
    lastSeen :: UTCTime
  }
  deriving (Eq, Show)

data Standing
  = Current
  | -- Valid, but the last recorded use is old enough to be recorded again
    NeedsTouch
  | Expired
  deriving (Eq, Show)

-- A session with a last-seen at or before the first cutoff, or a start at or before the second, has expired
data ExpiryCutoffs = ExpiryCutoffs
  { seenAtOrBefore :: UTCTime,
    startedAtOrBefore :: UTCTime
  }

expiryCutoffs :: SessionPolicy -> UTCTime -> ExpiryCutoffs
expiryCutoffs policy now =
  ExpiryCutoffs
    { seenAtOrBefore = addUTCTime (negate (inactivityTimeout policy)) now,
      startedAtOrBefore = addUTCTime (negate (absoluteLifetime policy)) now
    }

standing :: SessionPolicy -> UTCTime -> SessionTimes -> Standing
standing policy now times
  | lastSeen times <= seenAtOrBefore cutoffs || startedAt times <= startedAtOrBefore cutoffs = Expired
  | lastSeen times < addUTCTime (negate (touchInterval policy)) now = NeedsTouch
  | otherwise = Current
  where
    cutoffs = expiryCutoffs policy now
