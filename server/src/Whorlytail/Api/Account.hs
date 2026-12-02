{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Account
  ( AccountCommand (..),
    SomeAccountCommand (..),
    runAccountCommand,
    encodeAccountResult,
    encodeSessionToken,
  )
where

import Data.Aeson (FromJSON (..), Value (..), object, withObject, (.:), (.=))
import Data.Time (UTCTime)
import Whorlytail.Accounts.Db (AccountsDb, lookupCredentials, redeemInvite)
import Whorlytail.Accounts.Invite (inviteCodeHash)
import Whorlytail.Accounts.Password (PasswordHashingError, hashPassword, verifyPassword)
import Whorlytail.Accounts.Session (startSession)
import Whorlytail.Accounts.SessionPolicy (SessionPolicy)
import Whorlytail.Accounts.Types
import Whorlytail.Json (encodeOutcome)
import Whorlytail.Time.Zone (parseZoneName)

data AccountCommand r where
  SignUp :: InviteCode -> Username -> Password -> RequestedZone -> AccountCommand (Either SignUpRejection SessionToken)
  LogIn :: Username -> Password -> AccountCommand (Either LogInRejection SessionToken)

data SomeAccountCommand where
  SomeAccountCommand :: AccountCommand r -> SomeAccountCommand

runAccountCommand :: AccountsDb -> SessionPolicy -> UTCTime -> AccountCommand r -> IO (Either PasswordHashingError r)
runAccountCommand db policy now command = case command of
  SignUp _ (Username name) _ _ | not (usernameIsValid name) -> pure (Right (Left UsernameInvalid))
  SignUp _ _ password _ | Left tooWeak <- checkPassword password -> pure (Right (Left (SignUpPasswordRejected tooWeak)))
  SignUp code name password (RequestedZone requested) -> case parseZoneName requested of
    Left _ -> pure (Right (Left TimeZoneInvalid))
    Right zone -> do
      hashed <- hashPassword password
      case hashed of
        Left err -> pure (Left err)
        Right passwordHash -> do
          redeemed <- redeemInvite db (inviteCodeHash code) name passwordHash zone
          Right <$> traverse (startSession db policy now) redeemed
  LogIn name password -> do
    found <- lookupCredentials db name
    case found of
      Nothing -> pure (Right (Left InvalidCredentials))
      Just (accountId, stored) -> case verifyPassword password stored of
        Left err -> pure (Left err)
        Right False -> pure (Right (Left InvalidCredentials))
        Right True -> Right . Right <$> startSession db policy now accountId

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
    case tag of
      "signUp" -> SomeAccountCommand <$> (SignUp . InviteCode <$> fields .: "invite" <*> username <*> password <*> (RequestedZone <$> fields .: "timeZone"))
      "logIn" -> SomeAccountCommand <$> (LogIn <$> username <*> password)
      unknown -> fail ("unknown account command " <> show (unknown :: String))
