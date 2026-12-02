module Whorlytail.Time
  ( Zoned (..),
    DateTime (..),
    resolve,
    wallClock,
    atOrBefore,
    sameMoment,
  )
where

import Data.Time (LocalTime, UTCTime)
import Data.Time.Zones (LocalToUTCResult (..), localTimeToUTCFull, utcToLocalTimeTZ)
import Whorlytail.Time.Zone (ZoneName, zoneRules)

-- | An instant together with the zone it is shown in. There is no 'Eq' or
-- 'Ord': two values at the same moment in different zones are equivalent but
-- not equal, so instants are compared only with 'atOrBefore' and 'sameMoment'.
data Zoned = Zoned
  { zonedInstant :: UTCTime,
    zonedZone :: ZoneName
  }
  deriving (Show)

-- | A date as it is stored: either a fixed instant (something in the past, or
-- agreed to the second) or a wall-clock time in a zone, which names an instant
-- only once its zone's rules are applied.
data DateTime
  = Fixed Zoned
  | Wall LocalTime ZoneName
  deriving (Show)

-- | A wall-clock time that falls in a gap (skipped by a forward transition)
-- uses the offset from before the transition, so it lands after the gap. An
-- ambiguous one (repeated by a backward transition) is its first occurrence.
-- This is the rule of RFC 5545 and JSCalendar.
resolve :: DateTime -> Zoned
resolve (Fixed zoned) = zoned
resolve (Wall local zone) = Zoned (resolveLocal local) zone
  where
    resolveLocal wall = case localTimeToUTCFull (zoneRules zone) wall of
      LTUUnique {_ltuResult = instant} -> instant
      LTUAmbiguous {_ltuFirst = instant} -> instant
      LTUNone {_ltuResult = instant} -> instant

wallClock :: Zoned -> LocalTime
wallClock (Zoned instant zone) = utcToLocalTimeTZ (zoneRules zone) instant

atOrBefore :: Zoned -> Zoned -> Bool
atOrBefore earlier later = zonedInstant earlier <= zonedInstant later

sameMoment :: Zoned -> Zoned -> Bool
sameMoment a b = atOrBefore a b && atOrBefore b a
