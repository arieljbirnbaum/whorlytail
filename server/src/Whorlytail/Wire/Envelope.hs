{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE OverloadedStrings #-}

-- | HTTP request envelopes: sealed query tags plus routing / conditional-read fields.
module Whorlytail.Wire.Envelope
  ( WireBacklogQueryEnvelope (..),
    WirePlanQueryEnvelope (..),
    WireProfileQueryEnvelope (..),
    WirePlanRouting (..),
    backlogQueryEnvelopeKeys,
    planQueryEnvelopeKeys,
    profileQueryEnvelopeKeys,
    planRoutingKeys,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    HasObjectCodec (..),
    object,
    optionalField,
    requiredField,
    requiredFieldWith,
    (.=),
  )
import Data.Aeson (FromJSON (..), Key, ToJSON (..))
import Data.Int (Int64)
import Data.Text (Text)
import Whorlytail.Wire (parseJSONClosedViaCodec)
import Whorlytail.Wire.Plans (WirePlanQuery (..), planQueryTagCodec)
import Whorlytail.Wire.Profile (WireProfileQuery (..), profileQueryTagCodec)
import Whorlytail.Wire.Query (WireBacklogQuery (..), backlogQueryTagCodec)

-- | Plan-scoped backlog query body: required @plan@ URI, optional conditional @version@.
data WireBacklogQueryEnvelope = WireBacklogQueryEnvelope
  { wireBacklogEnvelopeQuery :: WireBacklogQuery,
    wireBacklogEnvelopePlan :: Text,
    wireBacklogEnvelopeVersion :: Maybe Int64
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireBacklogQueryEnvelope

backlogQueryEnvelopeKeys :: [Key]
backlogQueryEnvelopeKeys = ["query", "plan", "version"]

instance HasCodec WireBacklogQueryEnvelope where
  codec = object "BacklogQueryEnvelope" objectCodec

instance HasObjectCodec WireBacklogQueryEnvelope where
  objectCodec =
    WireBacklogQueryEnvelope
      <$> requiredFieldWith "query" backlogQueryTagCodec "Backlog query tag"
        .= wireBacklogEnvelopeQuery
      <*> requiredField "plan" "Plan URI" .= wireBacklogEnvelopePlan
      <*> optionalField "version" "Conditional read version" .= wireBacklogEnvelopeVersion

instance FromJSON WireBacklogQueryEnvelope where
  parseJSON = parseJSONClosedViaCodec backlogQueryEnvelopeKeys

-- | Account plans listing query body with optional conditional @version@.
data WirePlanQueryEnvelope = WirePlanQueryEnvelope
  { wirePlanEnvelopeQuery :: WirePlanQuery,
    wirePlanEnvelopeVersion :: Maybe Int64
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WirePlanQueryEnvelope

planQueryEnvelopeKeys :: [Key]
planQueryEnvelopeKeys = ["query", "version"]

instance HasCodec WirePlanQueryEnvelope where
  codec = object "PlanQueryEnvelope" objectCodec

instance HasObjectCodec WirePlanQueryEnvelope where
  objectCodec =
    WirePlanQueryEnvelope
      <$> requiredFieldWith "query" planQueryTagCodec "Plan query tag" .= wirePlanEnvelopeQuery
      <*> optionalField "version" "Conditional read version" .= wirePlanEnvelopeVersion

instance FromJSON WirePlanQueryEnvelope where
  parseJSON = parseJSONClosedViaCodec planQueryEnvelopeKeys

-- | Profile query body with optional conditional @version@.
data WireProfileQueryEnvelope = WireProfileQueryEnvelope
  { wireProfileEnvelopeQuery :: WireProfileQuery,
    wireProfileEnvelopeVersion :: Maybe Int64
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireProfileQueryEnvelope

profileQueryEnvelopeKeys :: [Key]
profileQueryEnvelopeKeys = ["query", "version"]

instance HasCodec WireProfileQueryEnvelope where
  codec = object "ProfileQueryEnvelope" objectCodec

instance HasObjectCodec WireProfileQueryEnvelope where
  objectCodec =
    WireProfileQueryEnvelope
      <$> requiredFieldWith "query" profileQueryTagCodec "Profile query tag"
        .= wireProfileEnvelopeQuery
      <*> optionalField "version" "Conditional read version" .= wireProfileEnvelopeVersion

instance FromJSON WireProfileQueryEnvelope where
  parseJSON = parseJSONClosedViaCodec profileQueryEnvelopeKeys

-- | Plan URI routing field carried beside working-data writes on plan-scoped RPCs.
data WirePlanRouting = WirePlanRouting
  { wireRoutedPlan :: Text
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WirePlanRouting

planRoutingKeys :: [Key]
planRoutingKeys = ["plan"]

instance HasCodec WirePlanRouting where
  codec = object "PlanRouting" objectCodec

instance HasObjectCodec WirePlanRouting where
  objectCodec =
    WirePlanRouting
      <$> requiredField "plan" "Plan URI" .= wireRoutedPlan

instance FromJSON WirePlanRouting where
  parseJSON = parseJSONClosedViaCodec planRoutingKeys
