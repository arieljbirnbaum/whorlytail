{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Whole request bodies: an object whose single key names the request kind.
--
-- These codecs publish the shape and encode it. The handlers decode a body in
-- steps, because a session is checked before the body is read.
module Whorlytail.Wire.Request
  ( WireQueryRequest (..),
    WireCommandRequest (..),
    WirePlanCommandEnvelope (..),
    WireBacklogCommandEnvelope (..),
    WireProfileCommandEnvelope (..),
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    HasObjectCodec (..),
    JSONObjectCodec,
    ValueCodec,
    dimapCodec,
    disjointMatchChoiceCodec,
    lmapCodec,
    mapToEncoder,
    object,
    pureCodec,
    requiredField,
    (.=),
  )
import Data.Aeson (ToJSON)
import Data.HashMap.Strict qualified as HashMap
import Data.Text (Text)
import Data.Void (absurd)
import Whorlytail.Wire.Account (WireAccountCommand)
import Whorlytail.Wire.Command (WireBacklogCommand, backlogCommandUnion)
import Whorlytail.Wire.Envelope
  ( WireBacklogQueryEnvelope,
    WirePlanQueryEnvelope,
    WirePlanRouting,
    WireProfileQueryEnvelope,
  )
import Whorlytail.Wire.Error (WireEmptyObject)
import Whorlytail.Wire.Plans (WirePlanCommand, planCommandUnion)
import Whorlytail.Wire.Profile (WireProfileCommand, profileCommandUnion)
import Whorlytail.Wire.Union (CommandUnion (..), beside, commandUnionCodec)
import Whorlytail.Wire.WorkingData (WireWorkingData)

data WirePlanCommandEnvelope = WirePlanCommandEnvelope WirePlanCommand WireWorkingData
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WirePlanCommandEnvelope

instance HasCodec WirePlanCommandEnvelope where
  codec = object "PlanCommandEnvelope" objectCodec

instance HasObjectCodec WirePlanCommandEnvelope where
  objectCodec =
    dimapCodec
      (uncurry WirePlanCommandEnvelope)
      (\(WirePlanCommandEnvelope command working) -> (command, working))
      (commandUnionCodec (planCommandUnion `beside` objectCodec))

data WireBacklogCommandEnvelope
  = WireBacklogCommandEnvelope WireBacklogCommand WirePlanRouting WireWorkingData
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireBacklogCommandEnvelope

instance HasCodec WireBacklogCommandEnvelope where
  codec = object "BacklogCommandEnvelope" objectCodec

instance HasObjectCodec WireBacklogCommandEnvelope where
  objectCodec =
    dimapCodec
      (\((command, routing), working) -> WireBacklogCommandEnvelope command routing working)
      (\(WireBacklogCommandEnvelope command routing working) -> ((command, routing), working))
      (commandUnionCodec (backlogCommandUnion `beside` objectCodec `beside` objectCodec))

-- | Only @setTimeZone@ is a working-data write, and it always carries the fields.
data WireProfileCommandEnvelope
  = WireProfileCommandEnvelope WireProfileCommand (Maybe WireWorkingData)
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireProfileCommandEnvelope

instance HasCodec WireProfileCommandEnvelope where
  codec = object "ProfileCommandEnvelope" objectCodec

instance HasObjectCodec WireProfileCommandEnvelope where
  objectCodec =
    dimapCodec
      (uncurry WireProfileCommandEnvelope)
      (\(WireProfileCommandEnvelope command working) -> (command, working))
      (commandUnionCodec CommandUnion {commandEncoder = enc, commandDecoders = dec})
    where
      enc (command, working) =
        let (tag, commandFields) = commandEncoder profileCommandUnion command
         in (tag, commandFields .= fst <* maybe (pureCodec ()) (`mapToEncoder` workingDataFields) working)
      dec = HashMap.mapWithKey (fmap . withWorkingData) (commandDecoders profileCommandUnion)
      withWorkingData tag commandFields
        | tag == "setTimeZone" = (,) <$> commandFields <*> lmapCodec absurd (Just <$> workingDataFields)
        | otherwise = (,Nothing) <$> commandFields

workingDataFields :: JSONObjectCodec WireWorkingData
workingDataFields = objectCodec

data WireQueryRequest
  = WirePlanListQuery WirePlanQueryEnvelope
  | WireProfileRead WireProfileQueryEnvelope
  | WirePlanRead WireBacklogQueryEnvelope
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireQueryRequest

instance HasCodec WireQueryRequest where
  codec =
    disjointMatchChoiceCodec
      (kind "plans" "The account's plans" WirePlanListQuery)
      ( disjointMatchChoiceCodec
          (kind "profile" "The signed-in account" WireProfileRead)
          (kind "plan" "One plan's working data" WirePlanRead)
          id
      )
      ( \case
          WirePlanListQuery query -> Left query
          WireProfileRead query -> Right (Left query)
          WirePlanRead query -> Right (Right query)
      )

data WireCommandRequest
  = WireAccountRequest WireAccountCommand
  | WireLogOutRequest WireEmptyObject
  | WirePlansRequest WirePlanCommandEnvelope
  | WireProfileRequest WireProfileCommandEnvelope
  | WirePlanRequest WireBacklogCommandEnvelope
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireCommandRequest

instance HasCodec WireCommandRequest where
  codec =
    disjointMatchChoiceCodec
      (kind "account" "A command that needs no session" WireAccountRequest)
      ( disjointMatchChoiceCodec
          (kind "logOut" "End the session" WireLogOutRequest)
          ( disjointMatchChoiceCodec
              (kind "plans" "Change the account's plans" WirePlansRequest)
              ( disjointMatchChoiceCodec
                  (kind "profile" "Change the signed-in account" WireProfileRequest)
                  (kind "plan" "Change one plan's working data" WirePlanRequest)
                  id
              )
              id
          )
          id
      )
      ( \case
          WireAccountRequest command -> Left command
          WireLogOutRequest nothing -> Right (Left nothing)
          WirePlansRequest command -> Right (Right (Left command))
          WireProfileRequest command -> Right (Right (Right (Left command)))
          WirePlanRequest command -> Right (Right (Right (Right command)))
      )

kind :: (HasCodec payload) => Text -> Text -> (payload -> request) -> ValueCodec payload request
kind key doc toRequest = object key (toRequest <$> requiredField key doc)
