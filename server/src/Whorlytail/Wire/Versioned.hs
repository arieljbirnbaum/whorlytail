{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Versioned query-response envelope owned by autodocodec.
module Whorlytail.Wire.Versioned
  ( WireVersionedRead (..),
    unmodifiedKeys,
    snapshotKeys,
    wireVersionedReadCodec,
    parseWireVersionedRead,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    JSONCodec,
    dimapCodec,
    disjointEitherCodec,
    nullCodec,
    object,
    requiredField,
    requiredFieldWith,
    (.=),
  )
import Data.Aeson (FromJSON (..), Key, ToJSON (..), Value (..), withObject)
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (Parser)
import Data.Int (Int64)
import Whorlytail.Wire (parseJSONClosedVia)

-- | A conditional read answer: match with no body, or a snapshot carrying @result@.
data WireVersionedRead
  = WireUnmodified Int64
  | WireSnapshot Int64 Value
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireVersionedRead

unmodifiedKeys :: [Key]
unmodifiedKeys = ["unmodified", "version"]

snapshotKeys :: [Key]
snapshotKeys = ["version", "result"]

wireVersionedReadCodec :: JSONCodec WireVersionedRead
wireVersionedReadCodec = codec

instance HasCodec WireVersionedRead where
  codec =
    dimapCodec decode encode $
      disjointEitherCodec
        (object "UnmodifiedRead" unmodifiedObject)
        (object "SnapshotRead" snapshotObject)
    where
      unmodifiedObject =
        (\() version -> version)
          <$> requiredFieldWith "unmodified" nullCodec "Conditional read matched the current version"
            .= const ()
          <*> requiredField "version" "Current resource version" .= id
      snapshotObject =
        (,)
          <$> requiredField "version" "Current resource version" .= fst
          <*> requiredField "result" "Resource representation" .= snd
      decode = either WireUnmodified (uncurry WireSnapshot)
      encode = \case
        WireUnmodified version -> Left version
        WireSnapshot version result -> Right (version, result)

-- | Closed decode: each variant has its own key allow-list.
parseWireVersionedRead :: Value -> Parser WireVersionedRead
parseWireVersionedRead value =
  withObject
    "VersionedRead"
    ( \fields ->
        case (KeyMap.member "unmodified" fields, KeyMap.member "result" fields) of
          (True, False) ->
            WireUnmodified
              <$> parseJSONClosedVia unmodifiedVersionCodec unmodifiedKeys value
          (False, True) ->
            uncurry WireSnapshot
              <$> parseJSONClosedVia snapshotPairCodec snapshotKeys value
          (True, True) -> fail "versioned read cannot have both unmodified and result"
          (False, False) -> fail "versioned read needs unmodified or result"
    )
    value
  where
    unmodifiedVersionCodec =
      object "UnmodifiedRead" $
        (\() version -> version)
          <$> requiredFieldWith "unmodified" nullCodec "Conditional read matched the current version"
            .= const ()
          <*> requiredField "version" "Current resource version" .= id
    snapshotPairCodec =
      object "SnapshotRead" $
        (,)
          <$> requiredField "version" "Current resource version" .= fst
          <*> requiredField "result" "Resource representation" .= snd

instance FromJSON WireVersionedRead where
  parseJSON = parseWireVersionedRead
