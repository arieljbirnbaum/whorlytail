{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Account-level plan command, query, and listing wire shapes owned by autodocodec.
module Whorlytail.Wire.Plans
  ( WirePlanAccent (..),
    WirePlanCommand (..),
    WirePlanQuery (..),
    WirePlanListing (..),
    planCommandUnion,
    planCommandKeys,
    planQueryKeys,
    planListingKeys,
    planQueryTagCodec,
    parseWirePlanCommand,
    parseWirePlanQuery,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    HasObjectCodec (..),
    JSONCodec,
    dimapCodec,
    mapToDecoder,
    maybeCodec,
    mapToEncoder,
    object,
    parseJSONViaCodec,
    requiredField,
    requiredFieldWith,
    stringConstCodec,
    (.=),
  )
import Data.Aeson (FromJSON (..), Key, Object, ToJSON (..), Value (..), withObject, (.:))
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (Parser)
import Data.HashMap.Strict qualified as HashMap
import Data.List.NonEmpty (NonEmpty ((:|)))
import Data.Text (Text)
import Whorlytail.PlanAccent (PlanAccent, renderPlanAccent)
import Whorlytail.Wire (parseJSONClosedViaCodec, unexpectedFields)
import Whorlytail.Wire.Union (CommandUnion (..), commandUnionCodec)

newtype WirePlanAccent = WirePlanAccent PlanAccent
  deriving stock (Eq, Show)

instance HasCodec WirePlanAccent where
  codec = stringConstCodec (fmap named (minBound :| [succ minBound .. maxBound]))
    where
      named accent = (WirePlanAccent accent, renderPlanAccent accent)

data WirePlanCommand
  = WireCreatePlan Text Text
  | WireRenamePlan Text Text
  | WireSetPlanTimeZone Text Text
  | WireClearPlanTimeZone Text
  | WireSetPlanAccent Text WirePlanAccent
  | WireClearPlanAccent Text
  | WireDeletePlan Text
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WirePlanCommand

planCommandKeys :: Text -> Maybe [Key]
planCommandKeys = \case
  "createPlan" -> Just ["command", "plan", "name"]
  "renamePlan" -> Just ["command", "plan", "name"]
  "setPlanTimeZone" -> Just ["command", "plan", "timeZone"]
  "clearPlanTimeZone" -> Just ["command", "plan"]
  "setPlanAccent" -> Just ["command", "plan", "accent"]
  "clearPlanAccent" -> Just ["command", "plan"]
  "deletePlan" -> Just ["command", "plan"]
  _ -> Nothing

instance HasCodec WirePlanCommand where
  codec = object "PlanCommand" objectCodec

instance HasObjectCodec WirePlanCommand where
  objectCodec = commandUnionCodec planCommandUnion

planCommandUnion :: CommandUnion WirePlanCommand
planCommandUnion = CommandUnion {commandEncoder = enc, commandDecoders = dec}
  where
    planField = requiredField "plan" "Plan URI"
    nameField = requiredField "name" "Plan name"
    timeZoneField = requiredField "timeZone" "Requested plan time zone"
    namedPlanFields =
      (,)
        <$> planField .= fst
        <*> nameField .= snd
    zonePlanFields =
      (,)
        <$> planField .= fst
        <*> timeZoneField .= snd
    accentPlanFields =
      (,)
        <$> planField .= fst
        <*> requiredField "accent" "Plan accent" .= snd
    enc = \case
      WireCreatePlan plan name -> ("createPlan", mapToEncoder (plan, name) namedPlanFields)
      WireRenamePlan plan name -> ("renamePlan", mapToEncoder (plan, name) namedPlanFields)
      WireSetPlanTimeZone plan zone ->
        ("setPlanTimeZone", mapToEncoder (plan, zone) zonePlanFields)
      WireClearPlanTimeZone plan ->
        ("clearPlanTimeZone", mapToEncoder plan planField)
      WireSetPlanAccent plan accent -> ("setPlanAccent", mapToEncoder (plan, accent) accentPlanFields)
      WireClearPlanAccent plan -> ("clearPlanAccent", mapToEncoder plan planField)
      WireDeletePlan plan -> ("deletePlan", mapToEncoder plan planField)
    dec =
      HashMap.fromList
        [ ("createPlan", ("createPlan", mapToDecoder (uncurry WireCreatePlan) namedPlanFields)),
          ("renamePlan", ("renamePlan", mapToDecoder (uncurry WireRenamePlan) namedPlanFields)),
          ( "setPlanTimeZone",
            ("setPlanTimeZone", mapToDecoder (uncurry WireSetPlanTimeZone) zonePlanFields)
          ),
          ( "clearPlanTimeZone",
            ("clearPlanTimeZone", mapToDecoder WireClearPlanTimeZone planField)
          ),
          ("setPlanAccent", ("setPlanAccent", mapToDecoder (uncurry WireSetPlanAccent) accentPlanFields)),
          ("clearPlanAccent", ("clearPlanAccent", mapToDecoder WireClearPlanAccent planField)),
          ("deletePlan", ("deletePlan", mapToDecoder WireDeletePlan planField))
        ]

parseWirePlanCommand :: [Key] -> Object -> Parser WirePlanCommand
parseWirePlanCommand extra fields = do
  tag <- fields .: "command"
  own <- maybe (fail ("unknown plan command " <> show tag)) pure (planCommandKeys tag)
  unexpectedFields (own <> extra) fields
  parseJSONViaCodec (Object (KeyMap.filterWithKey (\k _ -> k `elem` own) fields))

data WirePlanQuery
  = WireListPlans
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WirePlanQuery

planQueryKeys :: [Key]
planQueryKeys = ["query"]

planQueryTagCodec :: JSONCodec WirePlanQuery
planQueryTagCodec =
  dimapCodec (const WireListPlans) (const ()) $
    stringConstCodec (((), "listPlans") :| [])

instance HasCodec WirePlanQuery where
  codec = object "PlanQuery" objectCodec

instance HasObjectCodec WirePlanQuery where
  objectCodec =
    id
      <$> requiredFieldWith "query" planQueryTagCodec "Plan query tag" .= id

-- | Decode a plan query. @extra@ names envelope keys (e.g. @version@) allowed beside the codec's own;
-- only the codec's keys are passed to autodocodec.
parseWirePlanQuery :: [Key] -> Object -> Parser WirePlanQuery
parseWirePlanQuery extra fields = do
  unexpectedFields (planQueryKeys <> extra) fields
  parseJSONViaCodec (Object (KeyMap.filterWithKey (\k _ -> k `elem` planQueryKeys) fields))

data WirePlanListing = WirePlanListing
  { wireListedPlan :: Text,
    wireListedName :: Text,
    wireListedCreatedAt :: Text,
    wireListedTimeZone :: Maybe Text,
    wireListedEffectiveTimeZone :: Text,
    wireListedAccent :: Maybe WirePlanAccent
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WirePlanListing

planListingKeys :: [Key]
planListingKeys = ["plan", "name", "createdAt", "timeZone", "effectiveTimeZone", "accent"]

instance HasCodec WirePlanListing where
  codec = object "PlanListing" objectCodec

instance HasObjectCodec WirePlanListing where
  objectCodec =
    WirePlanListing
      <$> requiredField "plan" "Plan URI" .= wireListedPlan
      <*> requiredField "name" "Plan name" .= wireListedName
      <*> requiredField "createdAt" "Creation timestamp" .= wireListedCreatedAt
      <*> requiredField "timeZone" "Plan zone override, or null" .= wireListedTimeZone
      <*> requiredField "effectiveTimeZone" "Zone new dates start in" .= wireListedEffectiveTimeZone
      <*> requiredFieldWith "accent" (maybeCodec codec) "Chosen plan accent, or null" .= wireListedAccent

instance FromJSON WirePlanListing where
  parseJSON = parseJSONClosedViaCodec planListingKeys

instance FromJSON WirePlanCommand where
  parseJSON = withObject "PlanCommand" (parseWirePlanCommand [])

instance FromJSON WirePlanQuery where
  parseJSON = withObject "PlanQuery" (parseWirePlanQuery [])
