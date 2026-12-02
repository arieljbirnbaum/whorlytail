{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Time.Zone
  ( ZoneName,
    UnknownZone (..),
    parseZoneName,
    renderZoneName,
    zoneRules,
    effectiveZone,
  )
where

import Data.Maybe (fromMaybe)
import Data.Text (Text)
import Data.Text.Encoding (decodeUtf8, encodeUtf8)
import Data.Time.Zones (TZ)
import Data.Time.Zones.All (TZLabel, fromTZName, toTZName, tzByLabel)

-- | An IANA zone known to the bundled tz database. The database is the pinned
-- tzdata package, never the system's zoneinfo, so a name is valid or not the
-- same way on every machine.
newtype ZoneName = ZoneName TZLabel
  deriving (Eq, Ord, Show)

newtype UnknownZone = UnknownZone Text
  deriving (Eq, Show)

parseZoneName :: Text -> Either UnknownZone ZoneName
parseZoneName name = maybe (Left (UnknownZone name)) (Right . ZoneName) (fromTZName (encodeUtf8 name))

renderZoneName :: ZoneName -> Text
renderZoneName (ZoneName label) = decodeUtf8 (toTZName label)

zoneRules :: ZoneName -> TZ
zoneRules (ZoneName label) = tzByLabel label

-- | The zone a new date starts in. Each level may override the one outside it:
-- the account's zone first, then the overrides from the outermost level (the
-- plan) to the innermost (a calendar or track). The innermost override that is
-- set wins. The client's app settings are the level outside the account and
-- stay on the client.
effectiveZone :: ZoneName -> [Maybe ZoneName] -> ZoneName
effectiveZone = foldl (\inherited override -> fromMaybe inherited override)
