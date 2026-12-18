{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Account command wire shapes owned by autodocodec.
module Whorlytail.Wire.Account
  ( WireSessionDelivery (..),
    WireAccountCommand (..),
    accountCommandKeys,
    parseWireAccountCommand,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    HasObjectCodec (..),
    JSONCodec,
    discriminatedUnionCodec,
    mapToDecoder,
    mapToEncoder,
    object,
    parseJSONViaCodec,
    requiredField,
    requiredFieldWith,
    stringConstCodec,
    (.=),
  )
import Data.Aeson (FromJSON (..), Key, ToJSON (..), Value (..), withObject, (.:))
import Data.Aeson.Types (Parser)
import Data.HashMap.Strict qualified as HashMap
import Data.List.NonEmpty (NonEmpty ((:|)))
import Data.Text (Text)
import Whorlytail.Wire (unexpectedFields)

data WireSessionDelivery
  = WireAsToken
  | WireAsCookie
  deriving stock (Eq, Show)

sessionDeliveryCodec :: JSONCodec WireSessionDelivery
sessionDeliveryCodec =
  stringConstCodec $
    (WireAsToken, "token")
      :| [(WireAsCookie, "cookie")]

data WireAccountCommand
  = WireSignUp Text Text Text Text WireSessionDelivery
  | WireLogIn Text Text WireSessionDelivery
  | WireRequestPasswordReset Text
  | WireCompletePasswordReset Text Text
  | WireVerifyEmail Text
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireAccountCommand

accountCommandKeys :: Text -> Maybe [Key]
accountCommandKeys = \case
  "signUp" -> Just ["command", "invite", "username", "password", "timeZone", "deliverSessionAs"]
  "logIn" -> Just ["command", "username", "password", "deliverSessionAs"]
  "requestPasswordReset" -> Just ["command", "username"]
  "completePasswordReset" -> Just ["command", "token", "newPassword"]
  "verifyEmail" -> Just ["command", "token"]
  _ -> Nothing

instance HasCodec WireAccountCommand where
  codec = object "AccountCommand" objectCodec

instance HasObjectCodec WireAccountCommand where
  objectCodec = discriminatedUnionCodec "command" enc dec
    where
      inviteField = requiredField "invite" "Invite code"
      usernameField = requiredField "username" "Username"
      passwordField = requiredField "password" "Password"
      timeZoneField = requiredField "timeZone" "Requested time zone"
      deliveryField =
        requiredFieldWith "deliverSessionAs" sessionDeliveryCodec "How the session reaches the client"
      tokenField = requiredField "token" "One-time token"
      newPasswordField = requiredField "newPassword" "Replacement password"
      signUpFields =
        (,,,,)
          <$> inviteField .= (\(invite, _, _, _, _) -> invite)
          <*> usernameField .= (\(_, username, _, _, _) -> username)
          <*> passwordField .= (\(_, _, password, _, _) -> password)
          <*> timeZoneField .= (\(_, _, _, zone, _) -> zone)
          <*> deliveryField .= (\(_, _, _, _, delivery) -> delivery)
      logInFields =
        (,,)
          <$> usernameField .= (\(username, _, _) -> username)
          <*> passwordField .= (\(_, password, _) -> password)
          <*> deliveryField .= (\(_, _, delivery) -> delivery)
      completeFields =
        (,)
          <$> tokenField .= fst
          <*> newPasswordField .= snd
      enc = \case
        WireSignUp invite username password zone delivery ->
          ("signUp", mapToEncoder (invite, username, password, zone, delivery) signUpFields)
        WireLogIn username password delivery ->
          ("logIn", mapToEncoder (username, password, delivery) logInFields)
        WireRequestPasswordReset username ->
          ("requestPasswordReset", mapToEncoder username usernameField)
        WireCompletePasswordReset token password ->
          ("completePasswordReset", mapToEncoder (token, password) completeFields)
        WireVerifyEmail token ->
          ("verifyEmail", mapToEncoder token tokenField)
      dec =
        HashMap.fromList
          [ ( "signUp",
              ( "signUp",
                mapToDecoder
                  (\(invite, username, password, zone, delivery) -> WireSignUp invite username password zone delivery)
                  signUpFields
              )
            ),
            ( "logIn",
              ("logIn", mapToDecoder (\(username, password, delivery) -> WireLogIn username password delivery) logInFields)
            ),
            ( "requestPasswordReset",
              ("requestPasswordReset", mapToDecoder WireRequestPasswordReset usernameField)
            ),
            ( "completePasswordReset",
              ("completePasswordReset", mapToDecoder (uncurry WireCompletePasswordReset) completeFields)
            ),
            ("verifyEmail", ("verifyEmail", mapToDecoder WireVerifyEmail tokenField))
          ]

parseWireAccountCommand :: Value -> Parser WireAccountCommand
parseWireAccountCommand = withObject "AccountCommand" $ \o -> do
  tag <- o .: "command"
  own <- maybe (fail ("unknown account command " <> show tag)) pure (accountCommandKeys tag)
  unexpectedFields own o
  parseJSONViaCodec (Object o)

instance FromJSON WireAccountCommand where
  parseJSON = parseWireAccountCommand

instance HasCodec WireSessionDelivery where
  codec = sessionDeliveryCodec
