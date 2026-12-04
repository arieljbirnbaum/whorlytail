{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Account
  ( AccountCommand (..),
    SessionDelivery (..),
    SomeAccountCommand (..),
    runAccountCommand,
    encodeAccountResult,
    encodeSessionToken,
  )
where

import Data.Aeson.Types (Parser)
import Data.Aeson (FromJSON (..), Value (..), object, withObject, (.:), (.=))
import Data.Text (Text)
import Data.Time (UTCTime)
import Whorlytail.Accounts.Db (AccountsDb, lookupCredentials, redeemInvite)
import Whorlytail.Accounts.Invite (inviteCodeHash)
import Whorlytail.Accounts.Password (PasswordHashingError)
import Whorlytail.Accounts.PasswordHasher (PasswordHasher (..))
import Whorlytail.Accounts.Session (startSession)
import Whorlytail.Accounts.SessionPolicy (SessionPolicy)
import Whorlytail.Accounts.Types
import Whorlytail.Json (encodeOutcome, unexpectedFields)
import Whorlytail.Time.Zone (parseZoneName)

-- How the new session reaches the client. A browser has it set as a cookie that scripts cannot read, and
-- other clients (the phone app, tools) get the token in the response, to send as a bearer token.
data SessionDelivery
  = AsToken
  | AsCookie
  deriving (Eq, Show)

data AccountCommand r where
  SignUp :: InviteCode -> Username -> Password -> RequestedZone -> SessionDelivery -> AccountCommand (Either SignUpRejection SessionToken)
  LogIn :: Username -> Password -> SessionDelivery -> AccountCommand (Either LogInRejection SessionToken)

data SomeAccountCommand where
  SomeAccountCommand :: AccountCommand r -> SomeAccountCommand

runAccountCommand :: AccountsDb -> PasswordHasher -> SessionPolicy -> UTCTime -> AccountCommand r -> IO (Either PasswordHashingError r)
runAccountCommand db hasher policy now command = case command of
  SignUp _ (Username name) _ _ _ | not (usernameIsValid name) -> pure (Right (Left UsernameInvalid))
  SignUp _ _ password _ _ | Left tooWeak <- checkPassword password -> pure (Right (Left (SignUpPasswordRejected tooWeak)))
  SignUp code name password (RequestedZone requested) _ -> case parseZoneName requested of
    Left _ -> pure (Right (Left TimeZoneInvalid))
    Right zone -> do
      hashed <- hash hasher password
      case hashed of
        Left err -> pure (Left err)
        Right passwordHash -> do
          redeemed <- redeemInvite db (inviteCodeHash code) name passwordHash zone
          Right <$> traverse (startSession db policy now) redeemed
  LogIn name password _ -> do
    found <- lookupCredentials db name
    -- An unknown name is checked against a made-up hash, so that it costs as much as a wrong password
    -- and gets the same answer
    checked <- maybe (verify hasher password (unknownAccountHash hasher)) (verify hasher password . snd) found
    case (checked, found) of
      (Left err, _) -> pure (Left err)
      (Right True, Just (accountId, _)) -> Right . Right <$> startSession db policy now accountId
      _ -> pure (Right (Left InvalidCredentials))

encodeAccountResult :: AccountCommand r -> r -> Value
encodeAccountResult command = case command of
  SignUp {} -> encodeOutcome encodeSignUpRejection encodeSessionToken
  LogIn {} -> encodeOutcome encodeLogInRejection encodeSessionToken

encodeSessionToken :: SessionToken -> Value
encodeSessionToken (SessionToken token) = object ["session" .= token]

encodeSignUpRejection :: SignUpRejection -> Value
encodeSignUpRejection InviteInvalid = "inviteInvalid"
encodeSignUpRejection UsernameInvalid = "usernameInvalid"
encodeSignUpRejection UsernameTaken = "usernameTaken"
encodeSignUpRejection TimeZoneInvalid = "timeZoneInvalid"
encodeSignUpRejection (SignUpPasswordRejected rejection) = String (renderPasswordRejection rejection)

encodeLogInRejection :: LogInRejection -> Value
encodeLogInRejection InvalidCredentials = "invalidCredentials"

instance FromJSON SomeAccountCommand where
  parseJSON = withObject "AccountCommand" $ \fields -> do
    tag <- fields .: "command"
    let username = Username <$> fields .: "username"
        password = Password <$> fields .: "password"
        delivery = fields .: "deliverSessionAs" >>= parseDelivery
    case tag of
      "signUp" -> do
        unexpectedFields ["command", "invite", "username", "password", "timeZone", "deliverSessionAs"] fields
        SomeAccountCommand <$> (SignUp . InviteCode <$> fields .: "invite" <*> username <*> password <*> (RequestedZone <$> fields .: "timeZone") <*> delivery)
      "logIn" -> do
        unexpectedFields ["command", "username", "password", "deliverSessionAs"] fields
        SomeAccountCommand <$> (LogIn <$> username <*> password <*> delivery)
      unknown -> fail ("unknown account command " <> show (unknown :: String))

parseDelivery :: Text -> Parser SessionDelivery
parseDelivery "token" = pure AsToken
parseDelivery "cookie" = pure AsCookie
parseDelivery other = fail ("deliverSessionAs must be \"token\" or \"cookie\", not " <> show other)
