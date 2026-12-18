{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Working-data write metadata that rides beside command fields on the wire.
module Whorlytail.Wire.WorkingData
  ( WireWorkingData (..),
    workingDataKeys,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    HasObjectCodec (..),
    object,
    requiredField,
    (.=),
  )
import Data.Aeson (FromJSON (..), Key, ToJSON (..))
import Data.Int (Int64)
import Data.Text (Text)
import Whorlytail.Wire (parseJSONClosedViaCodec)

data WireWorkingData = WireWorkingData
  { wireIdempotencyKey :: Text,
    wireWorkingVersion :: Int64
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireWorkingData

workingDataKeys :: [Key]
workingDataKeys = ["idempotencyKey", "version"]

instance HasCodec WireWorkingData where
  codec = object "WorkingData" objectCodec

instance HasObjectCodec WireWorkingData where
  objectCodec =
    WireWorkingData
      <$> requiredField "idempotencyKey" "Client write key" .= wireIdempotencyKey
      <*> requiredField "version" "Expected resource version" .= wireWorkingVersion

instance FromJSON WireWorkingData where
  parseJSON = parseJSONClosedViaCodec workingDataKeys
