{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Profile command, query, and result wire shapes owned by autodocodec.
module Whorlytail.Wire.Profile
  ( WireProfileCommand (..),
    WireProfileQuery (..),
    WireProfileEmail (..),
    WireProfile (..),
    profileCommandUnion,
    profileCommandKeys,
    profileQueryKeys,
    profileEmailKeys,
    profileKeys,
    profileQueryTagCodec,
    parseWireProfileCommand,
    parseWireProfileQuery,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    HasObjectCodec (..),
    JSONCodec,
    boolCodec,
    dimapCodec,
    mapToDecoder,
    mapToEncoder,
    object,
    parseJSONViaCodec,
    requiredField,
    requiredFieldWith,
    stringConstCodec,
    (.=),
  )
import Autodocodec.Codec (Codec (EqCodec))
import Data.Aeson (FromJSON (..), Key, Object, ToJSON (..), Value (..), withObject, (.:))
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (Parser)
import Data.HashMap.Strict qualified as HashMap
import Data.List.NonEmpty (NonEmpty ((:|)))
import Data.Text (Text)
import Whorlytail.Wire (parseJSONClosedViaCodec, unexpectedFields)
import Whorlytail.Wire.Union (CommandUnion (..), commandUnionCodec)

data WireProfileCommand
  = WireSetTimeZone Text
  | WireChangePassword Text Text
  | WireRequestEmailChange Text
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireProfileCommand

profileCommandKeys :: Text -> Maybe [Key]
profileCommandKeys = \case
  "setTimeZone" -> Just ["command", "timeZone"]
  "changePassword" -> Just ["command", "currentPassword", "newPassword"]
  "requestEmailChange" -> Just ["command", "email"]
  _ -> Nothing

instance HasCodec WireProfileCommand where
  codec = object "ProfileCommand" objectCodec

instance HasObjectCodec WireProfileCommand where
  objectCodec = commandUnionCodec profileCommandUnion

profileCommandUnion :: CommandUnion WireProfileCommand
profileCommandUnion = CommandUnion {commandEncoder = enc, commandDecoders = dec}
  where
    timeZoneField = requiredField "timeZone" "Requested time zone"
    currentPasswordField = requiredField "currentPassword" "Current password"
    newPasswordField = requiredField "newPassword" "Replacement password"
    emailField = requiredField "email" "New email address"
    changePasswordFields =
      (,)
        <$> currentPasswordField .= fst
        <*> newPasswordField .= snd
    enc = \case
      WireSetTimeZone zone -> ("setTimeZone", mapToEncoder zone timeZoneField)
      WireChangePassword current new ->
        ("changePassword", mapToEncoder (current, new) changePasswordFields)
      WireRequestEmailChange email ->
        ("requestEmailChange", mapToEncoder email emailField)
    dec =
      HashMap.fromList
        [ ("setTimeZone", ("setTimeZone", mapToDecoder WireSetTimeZone timeZoneField)),
          ( "changePassword",
            ("changePassword", mapToDecoder (uncurry WireChangePassword) changePasswordFields)
          ),
          ( "requestEmailChange",
            ("requestEmailChange", mapToDecoder WireRequestEmailChange emailField)
          )
        ]

parseWireProfileCommand :: [Key] -> Object -> Parser WireProfileCommand
parseWireProfileCommand extra fields = do
  tag <- fields .: "command"
  own <- maybe (fail ("unknown profile command " <> show tag)) pure (profileCommandKeys tag)
  unexpectedFields (own <> extra) fields
  parseJSONViaCodec (Object (KeyMap.filterWithKey (\k _ -> k `elem` own) fields))

data WireProfileQuery
  = WireGetProfile
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireProfileQuery

profileQueryKeys :: [Key]
profileQueryKeys = ["query"]

profileQueryTagCodec :: JSONCodec WireProfileQuery
profileQueryTagCodec =
  dimapCodec (const WireGetProfile) (const ()) $
    stringConstCodec (((), "account") :| [])

instance HasCodec WireProfileQuery where
  codec = object "ProfileQuery" objectCodec

instance HasObjectCodec WireProfileQuery where
  objectCodec =
    id
      <$> requiredFieldWith "query" profileQueryTagCodec "Profile query tag" .= id

-- | Decode a profile query. @extra@ names envelope keys (e.g. @version@) allowed beside the codec's own;
-- only the codec's keys are passed to autodocodec.
parseWireProfileQuery :: [Key] -> Object -> Parser WireProfileQuery
parseWireProfileQuery extra fields = do
  unexpectedFields (profileQueryKeys <> extra) fields
  parseJSONViaCodec (Object (KeyMap.filterWithKey (\k _ -> k `elem` profileQueryKeys) fields))

data WireProfileEmail = WireProfileEmail
  { wireEmailAddress :: Text
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireProfileEmail

profileEmailKeys :: [Key]
profileEmailKeys = ["address", "verified"]

verifiedTrueCodec :: JSONCodec ()
verifiedTrueCodec = dimapCodec (const ()) (const True) (EqCodec True boolCodec)

instance HasCodec WireProfileEmail where
  codec = object "ProfileEmail" objectCodec

instance HasObjectCodec WireProfileEmail where
  objectCodec =
    (\address () -> WireProfileEmail address)
      <$> requiredField "address" "Verified email address" .= wireEmailAddress
      <*> requiredFieldWith "verified" verifiedTrueCodec "Always true for a listed address" .= const ()

instance FromJSON WireProfileEmail where
  parseJSON = parseJSONClosedViaCodec profileEmailKeys

data WireProfile = WireProfile
  { wireProfileUsername :: Text,
    wireProfileTimeZone :: Text,
    wireProfileEmail :: Maybe WireProfileEmail
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireProfile

profileKeys :: [Key]
profileKeys = ["username", "timeZone", "email"]

instance HasCodec WireProfile where
  codec = object "Profile" objectCodec

instance HasObjectCodec WireProfile where
  objectCodec =
    WireProfile
      <$> requiredField "username" "Account username" .= wireProfileUsername
      <*> requiredField "timeZone" "Account time zone" .= wireProfileTimeZone
      <*> requiredField "email" "Verified email, or null" .= wireProfileEmail

instance FromJSON WireProfile where
  parseJSON = parseJSONClosedViaCodec profileKeys

instance FromJSON WireProfileCommand where
  parseJSON = withObject "ProfileCommand" (parseWireProfileCommand [])

instance FromJSON WireProfileQuery where
  parseJSON = withObject "ProfileQuery" (parseWireProfileQuery [])
