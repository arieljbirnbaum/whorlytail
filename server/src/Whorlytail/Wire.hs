{-# LANGUAGE AllowAmbiguousTypes #-}
{-# LANGUAGE OverloadedStrings #-}
{-# LANGUAGE ScopedTypeVariables #-}
{-# LANGUAGE TypeApplications #-}

-- | Shared wire codecs: autodocodec owns the shape; decoding rejects unknown fields.
--
-- Autodocodec does not yet emit or enforce @additionalProperties: false@
-- (NorfairKing\/autodocodec#64). Every closed object therefore:
--
--   * declares its allow-list of keys,
--   * checks that list on decode via 'parseJSONClosedVia',
--   * seals generated JSON Schema with 'sealObjectSchemas'.
module Whorlytail.Wire
  ( parseJSONClosedVia,
    parseJSONClosedViaCodec,
    toJSONViaCodec,
    sealObjectSchemas,
    jsonSchemaSealedViaCodec,
    unexpectedFields,
  )
where

import Autodocodec (HasCodec, JSONCodec, codec, parseJSONVia, toJSONViaCodec)
import Autodocodec.Schema (jsonSchemaViaCodec)
import Data.Aeson (Key, Object, Value (..), toJSON, withObject)
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (Parser)

-- | A present field outside this list is a malformed request. Absence is left to the field parsers.
unexpectedFields :: [Key] -> Object -> Parser ()
unexpectedFields allowed fields = case filter (`notElem` allowed) (KeyMap.keys fields) of
  [] -> pure ()
  unexpected -> fail ("unexpected fields " <> show unexpected)

-- | Decode with a codec after rejecting keys outside 'allowed'.
parseJSONClosedVia :: JSONCodec a -> [Key] -> Value -> Parser a
parseJSONClosedVia c allowed = withObject "Object" $ \o -> do
  unexpectedFields allowed o
  parseJSONVia c (Object o)

parseJSONClosedViaCodec :: (HasCodec a) => [Key] -> Value -> Parser a
parseJSONClosedViaCodec = parseJSONClosedVia codec

-- | Recursively set @additionalProperties: false@ on every JSON Schema object
-- that declares @properties@ and does not already set @additionalProperties@.
sealObjectSchemas :: Value -> Value
sealObjectSchemas = go
  where
    go (Object o) = Object . fmap go . maybeSeal $ o
    go (Array xs) = Array (fmap go xs)
    go other = other

    maybeSeal o
      | KeyMap.member "properties" o,
        not (KeyMap.member "additionalProperties" o) =
          KeyMap.insert "additionalProperties" (Bool False) o
      | otherwise = o

jsonSchemaSealedViaCodec :: forall a. (HasCodec a) => Value
jsonSchemaSealedViaCodec = sealObjectSchemas (toJSON (jsonSchemaViaCodec @a))
