{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Accepted and rejected outcome envelopes owned by autodocodec.
module Whorlytail.Wire.Accepted
  ( WireAccepted (..),
    WireAcceptedAt (..),
    WireRejected (..),
    acceptedKeys,
    acceptedAtKeys,
    rejectedKeys,
    encodeWireAccepted,
    encodeWireAcceptedAt,
    encodeWireRejected,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    HasObjectCodec (..),
    nullCodec,
    object,
    requiredField,
    requiredFieldWith,
    (.=),
  )
import Data.Aeson (FromJSON (..), Key, ToJSON (..), Value, toJSON)
import Data.Aeson qualified as Aeson
import Data.Int (Int64)
import Whorlytail.Wire (parseJSONClosedViaCodec)
import Whorlytail.Wire.Rejection (rejectionValueCodec)

data WireAccepted = WireAccepted
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireAccepted

acceptedKeys :: [Key]
acceptedKeys = ["accepted"]

instance HasCodec WireAccepted where
  codec = object "Accepted" objectCodec

instance HasObjectCodec WireAccepted where
  objectCodec =
    (\() -> WireAccepted)
      <$> requiredFieldWith "accepted" nullCodec "Command accepted" .= const ()

instance FromJSON WireAccepted where
  parseJSON = parseJSONClosedViaCodec acceptedKeys

data WireAcceptedAt = WireAcceptedAt
  { wireAcceptedVersion :: Int64
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireAcceptedAt

acceptedAtKeys :: [Key]
acceptedAtKeys = ["accepted", "version"]

instance HasCodec WireAcceptedAt where
  codec = object "AcceptedAt" objectCodec

instance HasObjectCodec WireAcceptedAt where
  objectCodec =
    (\() version -> WireAcceptedAt version)
      <$> requiredFieldWith "accepted" nullCodec "Command accepted" .= const ()
      <*> requiredField "version" "Resource version after the write" .= wireAcceptedVersion

instance FromJSON WireAcceptedAt where
  parseJSON = parseJSONClosedViaCodec acceptedAtKeys

data WireRejected = WireRejected
  { wireRejection :: Value
  }
  deriving stock (Eq, Show)

rejectedKeys :: [Key]
rejectedKeys = ["rejected"]

-- | Preserve the domain-built rejection Value on the wire; schema still comes from 'HasCodec'.
instance ToJSON WireRejected where
  toJSON (WireRejected rejection) = Aeson.object ["rejected" Aeson..= rejection]

instance HasCodec WireRejected where
  codec = object "Rejected" objectCodec

instance HasObjectCodec WireRejected where
  objectCodec =
    WireRejected
      <$> requiredFieldWith "rejected" rejectionValueCodec "Domain rejection" .= wireRejection

instance FromJSON WireRejected where
  parseJSON = parseJSONClosedViaCodec rejectedKeys

encodeWireAccepted :: Value
encodeWireAccepted = toJSON WireAccepted

encodeWireAcceptedAt :: Int64 -> Value
encodeWireAcceptedAt version = toJSON (WireAcceptedAt version)

encodeWireRejected :: Value -> Value
encodeWireRejected rejection = toJSON (WireRejected rejection)
