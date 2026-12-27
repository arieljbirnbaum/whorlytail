{-# LANGUAGE OverloadedStrings #-}

-- The version and the idempotency key travel in the JSON body. Reads and working-data
-- writes share the field name "version"; the number under it depends on the resource.
module Whorlytail.Api.Conditional
  ( IdempotencyKey (..),
    keyText,
    maxIdempotencyKeyCodePoints,
    parseWrite,
    parseRequestedVersion,
    workingDataFields,
    readResponse,
    acceptedAt,
  )
where

import Autodocodec (HasCodec, toJSONViaCodec)
import Data.Aeson (Object, Value, (.:))
import Data.Aeson.Key (Key)
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (Parser, parseJSON, parseMaybe)
import Data.Int (Int64)
import Data.Text (Text)
import Data.Text qualified as Text
import Whorlytail.Wire.Accepted (encodeWireAcceptedAt)
import Whorlytail.Wire.Versioned (WireVersionedRead (..))

newtype IdempotencyKey = IdempotencyKey Text
  deriving (Eq, Show)

keyText :: IdempotencyKey -> Text
keyText (IdempotencyKey text) = text

-- Long enough for a UUID, short enough that one key cannot dominate a request
maxIdempotencyKeyCodePoints :: Int
maxIdempotencyKeyCodePoints = 128

-- Fields every working-data command carries besides its own. Reads allow version and not the key.
workingDataFields :: [Key]
workingDataFields = ["idempotencyKey", "version"]

parseWrite :: Object -> Parser (IdempotencyKey, Int64)
parseWrite fields = do
  key <- fields .: "idempotencyKey" >>= checkedKey
  version <- case KeyMap.lookup "version" fields of
    Just value -> versionNumber value
    Nothing -> fail "version is required"
  pure (key, version)

parseRequestedVersion :: Object -> Parser (Maybe Int64)
parseRequestedVersion = requestedVersion

-- Typed by the result's codec, so an answer always has the shape its schema publishes
readResponse :: (HasCodec result) => Maybe Int64 -> Int64 -> result -> Value
readResponse requested current result = toJSONViaCodec (conditionalRead requested current result)

conditionalRead :: Maybe Int64 -> Int64 -> result -> WireVersionedRead result
conditionalRead (Just wanted) current _ | wanted == current = WireUnmodified current
conditionalRead _ current result = WireSnapshot current result

acceptedAt :: Int64 -> Value
acceptedAt version = encodeWireAcceptedAt version

checkedKey :: Text -> Parser IdempotencyKey
checkedKey text
  | Text.null text = fail "idempotencyKey is empty"
  | Text.length text > maxIdempotencyKeyCodePoints = fail "idempotencyKey is too long"
  | otherwise = pure (IdempotencyKey text)

-- Absent means the client did not send one. Null and other JSON types are malformed.
requestedVersion :: Object -> Parser (Maybe Int64)
requestedVersion fields = case KeyMap.lookup "version" fields of
  Nothing -> pure Nothing
  Just value -> Just <$> versionNumber value

versionNumber :: Value -> Parser Int64
versionNumber value = case parseMaybe (parseJSON :: Value -> Parser Int64) value of
  Just version | version >= 0 -> pure version
  _ -> fail "version must be a non-negative integer"
