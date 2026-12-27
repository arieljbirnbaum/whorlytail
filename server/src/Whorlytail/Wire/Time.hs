{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}
{-# LANGUAGE TypeApplications #-}

module Whorlytail.Wire.Time
  ( WireDateTime (..),
    wireDateTimeKeys,
    wireFixedKeys,
    wireWallKeys,
    wireDateTimeCodec,
    closedDateTimeCodec,
    parseWireDateTime,
    resolveWireDateTime,
    encodeDateTime,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    JSONCodec,
    JSONObjectCodec,
    bimapCodec,
    disjointMatchChoiceCodec,
    object,
    requiredField,
    requiredFieldWith,
    toJSONViaCodec,
    (.=),
  )
import Data.Aeson (FromJSON (..), Key, ToJSON, Value, withObject, (.:))
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (Parser, parseEither)
import Data.Text (Text)
import Data.Text qualified as Text
import Data.Time (LocalTime, UTCTime)
import Data.Time.Format.ISO8601 (iso8601ParseM, iso8601Show)
import Whorlytail.Time (DateTime (..), Zoned (..))
import Whorlytail.Time.Zone (UnknownZone, parseZoneName, renderZoneName)
import Whorlytail.Wire (patterned, unexpectedFields)

data WireDateTime
  = WireFixed UTCTime Text
  | WireWall LocalTime Text
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireDateTime

wireDateTimeKeys :: [Key]
wireDateTimeKeys = ["fixed", "wall"]

wireFixedKeys :: [Key]
wireFixedKeys = ["instant", "timeZone"]

wireWallKeys :: [Key]
wireWallKeys = ["local", "timeZone"]

wireDateTimeCodec :: JSONCodec WireDateTime
wireDateTimeCodec = codec

instance HasCodec WireDateTime where
  codec =
    disjointMatchChoiceCodec
      (object "FixedDateTime" (uncurry WireFixed <$> requiredFieldWith "fixed" fixedBody "Pinned to an instant"))
      (object "WallDateTime" (uncurry WireWall <$> requiredFieldWith "wall" wallBody "Pinned to a wall clock"))
      ( \case
          WireFixed instant zone -> Left (instant, zone)
          WireWall local zone -> Right (local, zone)
      )
    where
      fixedBody = object "ZonedInstant" (zoned "instant" instantCodec "ISO 8601 instant, in UTC")
      wallBody = object "ZonedLocalTime" (zoned "local" localCodec "ISO 8601 local time, without an offset")
      instantCodec =
        patterned ("^" <> localPattern <> "Z$") $
          bimapCodec (parseEither parseInstant) (Text.pack . iso8601Show) codec
      localCodec =
        patterned ("^" <> localPattern <> "$") $
          bimapCodec (parseEither parseLocal) (Text.pack . iso8601Show) codec

-- | What 'iso8601Show' writes for the years 0000 to 9999: a day that exists, and a
-- time that may be a leap second or the 24:00:00 that ends a day.
localPattern :: Text
localPattern = "(?:" <> commonDay <> "|" <> leapDay <> ")T(?:" <> timeOfDay <> "|24:00:00)"
  where
    commonDay = "\\d{4}-(?:" <> Text.intercalate "|" [longMonth, shortMonth, february] <> ")"
    longMonth = "(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])"
    shortMonth = "(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)"
    february = "02-(?:0[1-9]|1\\d|2[0-8])"
    leapDay = "(?:\\d\\d(?:0[48]|[2468][048]|[13579][26])|(?:[02468][048]|[13579][26])00)-02-29"
    timeOfDay = "(?:[01]\\d|2[0-3]):[0-5]\\d:(?:[0-5]\\d|60)(?:\\.\\d+)?"

zoned :: Text -> JSONCodec time -> Text -> JSONObjectCodec (time, Text)
zoned key timeCodec doc =
  (,)
    <$> requiredFieldWith key timeCodec doc .= fst
    <*> requiredField "timeZone" "IANA time zone" .= snd

-- | Encodes like 'wireDateTimeCodec' and decodes with 'parseWireDateTime', which
-- refuses unknown fields. A codec cannot do both and still export its shape.
closedDateTimeCodec :: JSONCodec WireDateTime
closedDateTimeCodec =
  bimapCodec (parseEither parseWireDateTime) toJSONViaCodec (codec @Value)

parseWireDateTime :: Value -> Parser WireDateTime
parseWireDateTime = withObject "DateTime" $ \o -> do
  unexpectedFields wireDateTimeKeys o
  case (KeyMap.member "fixed" o, KeyMap.member "wall" o) of
    (True, False) -> do
      body <- o .: "fixed"
      parseFixed body
    (False, True) -> do
      body <- o .: "wall"
      parseWall body
    (True, True) -> fail "DateTime cannot mix fixed and wall"
    (False, False) -> fail "DateTime needs fixed or wall"
  where
    parseFixed = withObject "FixedDateTime" $ \fields -> do
      unexpectedFields wireFixedKeys fields
      instantText <- fields .: "instant"
      zone <- fields .: "timeZone"
      instant <- parseInstant instantText
      pure (WireFixed instant zone)
    parseWall = withObject "WallDateTime" $ \fields -> do
      unexpectedFields wireWallKeys fields
      localText <- fields .: "local"
      zone <- fields .: "timeZone"
      local <- parseLocal localText
      pure (WireWall local zone)

parseInstant :: Text -> Parser UTCTime
parseInstant text =
  maybe (fail ("invalid instant " <> show text)) pure (iso8601ParseM (Text.unpack text))

parseLocal :: Text -> Parser LocalTime
parseLocal text =
  maybe (fail ("invalid local time " <> show text)) pure (iso8601ParseM (Text.unpack text))

instance FromJSON WireDateTime where
  parseJSON = parseWireDateTime

resolveWireDateTime :: WireDateTime -> Either UnknownZone DateTime
resolveWireDateTime = \case
  WireFixed instant zoneText ->
    Fixed . Zoned instant <$> parseZoneName zoneText
  WireWall local zoneText ->
    Wall local <$> parseZoneName zoneText

encodeDateTime :: DateTime -> WireDateTime
encodeDateTime = \case
  Fixed (Zoned instant zone) -> WireFixed instant (renderZoneName zone)
  Wall local zone -> WireWall local (renderZoneName zone)
