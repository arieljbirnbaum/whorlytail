{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

-- | HTTP error and rejection body shapes owned by autodocodec.
module Whorlytail.Wire.Error
  ( WireEmptyObject (..),
    WireRetryAfter (..),
    WireRateLimited (..),
    WireVersionMismatch (..),
    WirePayloadTooLarge (..),
    WireUriDetail (..),
    WireErrorDetail (..),
    WireErrorBody (..),
    WireRejectedAt (..),
    WireSessionBody (..),
    emptyObjectKeys,
    retryAfterKeys,
    rateLimitedKeys,
    versionMismatchKeys,
    payloadTooLargeKeys,
    errorBodyKeys,
    rejectedAtKeys,
    sessionBodyKeys,
    encodeWireError,
    encodeWireRejectedAt,
    encodeWireSession,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    HasObjectCodec (..),
    disjointMatchChoicesCodec,
    object,
    pureCodec,
    requiredField,
    requiredFieldWith,
    (.=),
  )
import Data.Aeson (FromJSON (..), Key, ToJSON (..), Value, toJSON)
import Data.Aeson qualified as Aeson
import Data.Int (Int64)
import Data.Text (Text)
import Whorlytail.Wire (parseJSONClosedViaCodec)
import Whorlytail.Wire.Rejection (rejectionValueCodec)

data WireEmptyObject = WireEmptyObject
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireEmptyObject

emptyObjectKeys :: [Key]
emptyObjectKeys = []

instance HasCodec WireEmptyObject where
  codec = object "EmptyObject" objectCodec

instance HasObjectCodec WireEmptyObject where
  objectCodec = pureCodec WireEmptyObject

instance FromJSON WireEmptyObject where
  parseJSON = parseJSONClosedViaCodec emptyObjectKeys

data WireRetryAfter = WireRetryAfter
  { wireRetryAfterSeconds :: Int
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireRetryAfter

retryAfterKeys :: [Key]
retryAfterKeys = ["retryAfterSeconds"]

instance HasCodec WireRetryAfter where
  codec = object "RetryAfter" objectCodec

instance HasObjectCodec WireRetryAfter where
  objectCodec =
    WireRetryAfter
      <$> requiredField "retryAfterSeconds" "Seconds until retry is allowed" .= wireRetryAfterSeconds

instance FromJSON WireRetryAfter where
  parseJSON = parseJSONClosedViaCodec retryAfterKeys

data WireRateLimited = WireRateLimited
  { wireRateLimitedRetryAfterSeconds :: Int,
    wireRateLimitedScope :: Text
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireRateLimited

rateLimitedKeys :: [Key]
rateLimitedKeys = ["retryAfterSeconds", "scope"]

instance HasCodec WireRateLimited where
  codec = object "RateLimited" objectCodec

instance HasObjectCodec WireRateLimited where
  objectCodec =
    WireRateLimited
      <$> requiredField "retryAfterSeconds" "Seconds until retry is allowed" .= wireRateLimitedRetryAfterSeconds
      <*> requiredField "scope" "Which limiter fired" .= wireRateLimitedScope

instance FromJSON WireRateLimited where
  parseJSON = parseJSONClosedViaCodec rateLimitedKeys

data WireVersionMismatch = WireVersionMismatch
  { wireMismatchVersion :: Int64
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireVersionMismatch

versionMismatchKeys :: [Key]
versionMismatchKeys = ["version"]

instance HasCodec WireVersionMismatch where
  codec = object "VersionMismatch" objectCodec

instance HasObjectCodec WireVersionMismatch where
  objectCodec =
    WireVersionMismatch
      <$> requiredField "version" "Current resource version" .= wireMismatchVersion

instance FromJSON WireVersionMismatch where
  parseJSON = parseJSONClosedViaCodec versionMismatchKeys

data WirePayloadTooLarge = WirePayloadTooLarge
  { wireMaxBytes :: Int
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WirePayloadTooLarge

payloadTooLargeKeys :: [Key]
payloadTooLargeKeys = ["maxBytes"]

instance HasCodec WirePayloadTooLarge where
  codec = object "PayloadTooLarge" objectCodec

instance HasObjectCodec WirePayloadTooLarge where
  objectCodec =
    WirePayloadTooLarge
      <$> requiredField "maxBytes" "Maximum request body bytes" .= wireMaxBytes

instance FromJSON WirePayloadTooLarge where
  parseJSON = parseJSONClosedViaCodec payloadTooLargeKeys

-- | Closed URI rejection detail nested under @"uri"@.
data WireUriDetail
  = WireMalformedUri Text
  | WireForeignServer Text
  | WireForeignUser Text
  | WireOtherPlan Text
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireUriDetail

instance HasCodec WireUriDetail where
  codec =
    disjointMatchChoicesCodec
      [ (matchMalformedUri, object "MalformedUri" malformedUri),
        (matchForeignServer, object "ForeignServer" foreignServer),
        (matchForeignUser, object "ForeignUser" foreignUser),
        (matchOtherPlan, object "OtherPlan" otherPlan)
      ]
      (object "MalformedUri" malformedUri)
    where
      malformedUri =
        WireMalformedUri
          <$> requiredField "malformedUri" "Unparseable URI" .= \case
            WireMalformedUri uri -> uri
            _ -> ""
      foreignServer =
        WireForeignServer
          <$> requiredField "foreignServer" "Foreign server name" .= \case
            WireForeignServer uri -> uri
            _ -> ""
      foreignUser =
        WireForeignUser
          <$> requiredField "foreignUser" "Foreign username" .= \case
            WireForeignUser uri -> uri
            _ -> ""
      otherPlan =
        WireOtherPlan
          <$> requiredField "otherPlan" "Plan owned by another user" .= \case
            WireOtherPlan uri -> uri
            _ -> ""
      matchMalformedUri = \case
        detail@WireMalformedUri {} -> Just detail
        _ -> Nothing
      matchForeignServer = \case
        detail@WireForeignServer {} -> Just detail
        _ -> Nothing
      matchForeignUser = \case
        detail@WireForeignUser {} -> Just detail
        _ -> Nothing
      matchOtherPlan = \case
        detail@WireOtherPlan {} -> Just detail
        _ -> Nothing

-- | One-key error detail object under @"error"@.
data WireErrorDetail
  = WireMalformedRequest Text
  | WireUriRejection WireUriDetail
  | WireUnsupportedMediaType (Maybe Text)
  | WirePayloadTooLargeDetail WirePayloadTooLarge
  | WireNotFound Text
  | WirePlanNotFound Text
  | WireMethodNotAllowed Text
  | WireNotAcceptable WireEmptyObject
  | WireUnauthorized WireEmptyObject
  | WireOriginNotAllowed WireEmptyObject
  | WireRateLimitedDetail WireRateLimited
  | WireServerBusy WireRetryAfter
  | WireSessionExpired WireEmptyObject
  | WireInternal WireEmptyObject
  | WireVersionMismatchDetail WireVersionMismatch
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireErrorDetail

instance HasCodec WireErrorDetail where
  codec =
    disjointMatchChoicesCodec
      [ (matchMalformed, object "MalformedRequest" malformed),
        (matchUri, object "UriRejection" uri),
        (matchUnsupported, object "UnsupportedMediaType" unsupported),
        (matchPayload, object "PayloadTooLargeDetail" payload),
        (matchNotFound, object "NotFound" notFound),
        (matchPlanNotFound, object "PlanNotFound" planNotFound),
        (matchMethodNotAllowed, object "MethodNotAllowed" methodNotAllowed),
        (matchNotAcceptable, object "NotAcceptable" notAcceptable),
        (matchUnauthorized, object "Unauthorized" unauthorized),
        (matchOriginNotAllowed, object "OriginNotAllowed" originNotAllowed),
        (matchRateLimited, object "RateLimitedDetail" rateLimited),
        (matchServerBusy, object "ServerBusy" serverBusy),
        (matchSessionExpired, object "SessionExpired" sessionExpired),
        (matchInternal, object "Internal" internal),
        (matchVersionMismatch, object "VersionMismatchDetail" versionMismatch)
      ]
      (object "MalformedRequest" malformed)
    where
      emptyWire = WireEmptyObject
      malformed =
        WireMalformedRequest
          <$> requiredField "malformedRequest" "Parse failure" .= \case
            WireMalformedRequest message -> message
            _ -> ""
      uri =
        WireUriRejection
          <$> requiredField "uri" "URI rejection" .= \case
            WireUriRejection detail -> detail
            _ -> WireMalformedUri ""
      unsupported =
        WireUnsupportedMediaType
          <$> requiredField "unsupportedMediaType" "Media type" .= \case
            WireUnsupportedMediaType media -> media
            _ -> Nothing
      payload =
        WirePayloadTooLargeDetail
          <$> requiredField "payloadTooLarge" "Size limit" .= \case
            WirePayloadTooLargeDetail detail -> detail
            _ -> WirePayloadTooLarge 0
      notFound =
        WireNotFound
          <$> requiredField "notFound" "Missing path" .= \case
            WireNotFound path -> path
            _ -> ""
      planNotFound =
        WirePlanNotFound
          <$> requiredField "planNotFound" "Unknown plan URI" .= \case
            WirePlanNotFound uriText -> uriText
            _ -> ""
      methodNotAllowed =
        WireMethodNotAllowed
          <$> requiredField "methodNotAllowed" "HTTP method" .= \case
            WireMethodNotAllowed method -> method
            _ -> ""
      notAcceptable =
        WireNotAcceptable
          <$> requiredField "notAcceptable" "Not acceptable" .= \case
            WireNotAcceptable empty -> empty
            _ -> emptyWire
      unauthorized =
        WireUnauthorized
          <$> requiredField "unauthorized" "Missing session" .= \case
            WireUnauthorized empty -> empty
            _ -> emptyWire
      originNotAllowed =
        WireOriginNotAllowed
          <$> requiredField "originNotAllowed" "Foreign origin" .= \case
            WireOriginNotAllowed empty -> empty
            _ -> emptyWire
      rateLimited =
        WireRateLimitedDetail
          <$> requiredField "rateLimited" "Rate limit" .= \case
            WireRateLimitedDetail detail -> detail
            _ -> WireRateLimited 0 ""
      serverBusy =
        WireServerBusy
          <$> requiredField "serverBusy" "Server busy" .= \case
            WireServerBusy detail -> detail
            _ -> WireRetryAfter 0
      sessionExpired =
        WireSessionExpired
          <$> requiredField "sessionExpired" "Expired session" .= \case
            WireSessionExpired empty -> empty
            _ -> emptyWire
      internal =
        WireInternal
          <$> requiredField "internal" "Internal error" .= \case
            WireInternal empty -> empty
            _ -> emptyWire
      versionMismatch =
        WireVersionMismatchDetail
          <$> requiredField "versionMismatch" "Stale version" .= \case
            WireVersionMismatchDetail detail -> detail
            _ -> WireVersionMismatch 0
      matchMalformed = \case
        detail@WireMalformedRequest {} -> Just detail
        _ -> Nothing
      matchUri = \case
        detail@WireUriRejection {} -> Just detail
        _ -> Nothing
      matchUnsupported = \case
        detail@WireUnsupportedMediaType {} -> Just detail
        _ -> Nothing
      matchPayload = \case
        detail@WirePayloadTooLargeDetail {} -> Just detail
        _ -> Nothing
      matchNotFound = \case
        detail@WireNotFound {} -> Just detail
        _ -> Nothing
      matchPlanNotFound = \case
        detail@WirePlanNotFound {} -> Just detail
        _ -> Nothing
      matchMethodNotAllowed = \case
        detail@WireMethodNotAllowed {} -> Just detail
        _ -> Nothing
      matchNotAcceptable = \case
        detail@WireNotAcceptable {} -> Just detail
        _ -> Nothing
      matchUnauthorized = \case
        detail@WireUnauthorized {} -> Just detail
        _ -> Nothing
      matchOriginNotAllowed = \case
        detail@WireOriginNotAllowed {} -> Just detail
        _ -> Nothing
      matchRateLimited = \case
        detail@WireRateLimitedDetail {} -> Just detail
        _ -> Nothing
      matchServerBusy = \case
        detail@WireServerBusy {} -> Just detail
        _ -> Nothing
      matchSessionExpired = \case
        detail@WireSessionExpired {} -> Just detail
        _ -> Nothing
      matchInternal = \case
        detail@WireInternal {} -> Just detail
        _ -> Nothing
      matchVersionMismatch = \case
        detail@WireVersionMismatchDetail {} -> Just detail
        _ -> Nothing

data WireErrorBody = WireErrorBody
  { wireErrorDetail :: WireErrorDetail
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireErrorBody

errorBodyKeys :: [Key]
errorBodyKeys = ["error"]

instance HasCodec WireErrorBody where
  codec = object "ErrorBody" objectCodec

instance HasObjectCodec WireErrorBody where
  objectCodec =
    WireErrorBody
      <$> requiredField "error" "Error detail object" .= wireErrorDetail

instance FromJSON WireErrorBody where
  parseJSON = parseJSONClosedViaCodec errorBodyKeys

data WireRejectedAt = WireRejectedAt
  { wireRejectedValue :: Value,
    wireRejectedVersion :: Int64
  }
  deriving stock (Eq, Show)

rejectedAtKeys :: [Key]
rejectedAtKeys = ["rejected", "version"]

-- | Preserve the domain-built rejection Value on the wire; schema still comes from 'HasCodec'.
instance ToJSON WireRejectedAt where
  toJSON (WireRejectedAt rejection version) =
    Aeson.object
      [ "rejected" Aeson..= rejection,
        "version" Aeson..= version
      ]

instance HasCodec WireRejectedAt where
  codec = object "RejectedAt" objectCodec

instance HasObjectCodec WireRejectedAt where
  objectCodec =
    WireRejectedAt
      <$> requiredFieldWith "rejected" rejectionValueCodec "Domain rejection" .= wireRejectedValue
      <*> requiredField "version" "Unmoved resource version" .= wireRejectedVersion

instance FromJSON WireRejectedAt where
  parseJSON = parseJSONClosedViaCodec rejectedAtKeys

data WireSessionBody = WireSessionBody
  { wireSessionToken :: Text
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireSessionBody

sessionBodyKeys :: [Key]
sessionBodyKeys = ["session"]

instance HasCodec WireSessionBody where
  codec = object "SessionBody" objectCodec

instance HasObjectCodec WireSessionBody where
  objectCodec =
    WireSessionBody
      <$> requiredField "session" "Bearer session token" .= wireSessionToken

instance FromJSON WireSessionBody where
  parseJSON = parseJSONClosedViaCodec sessionBodyKeys

encodeWireError :: WireErrorDetail -> Value
encodeWireError detail = toJSON (WireErrorBody detail)

encodeWireRejectedAt :: Value -> Int64 -> Value
encodeWireRejectedAt rejection version = toJSON (WireRejectedAt rejection version)

encodeWireSession :: Text -> Value
encodeWireSession token = toJSON (WireSessionBody token)
