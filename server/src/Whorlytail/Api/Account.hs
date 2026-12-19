{-# LANGUAGE GADTs #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Account
  ( AccountCommand (..),
    SessionDelivery (..),
    SomeAccountCommand (..),
    parseSomeAccountCommand,
    runAccountCommand,
    encodeAccountResult,
    encodeSessionToken,
  )
where

import Data.Aeson (FromJSON (..), Value (..))
import Data.Aeson.Types (Parser)
import Data.Text (Text)
import Data.Time (UTCTime, addUTCTime)
import Whorlytail.Accounts.Db
  ( AccountsDb,
    beginPasswordReset,
    consumeEmailVerification,
    consumePasswordReset,
    lookupCredentials,
    lookupVerifiedEmail,
    redeemInvite,
    setPasswordEndingSessions,
  )
import Whorlytail.Accounts.Invite (inviteCodeHash)
import Whorlytail.Accounts.Password (PasswordHashingError)
import Whorlytail.Accounts.PasswordHasher (PasswordHasher (..))
import Whorlytail.Accounts.Session (startSession)
import Whorlytail.Accounts.SessionPolicy (SessionPolicy)
import Whorlytail.Accounts.Token (hashToken, randomToken)
import Whorlytail.Accounts.Types
import Whorlytail.Config (MailFileSettings (..))
import Whorlytail.Json (encodeOutcome)
import Whorlytail.Mail (MailIdentity, Mailer (..), passwordResetMessage)
import Whorlytail.Time.Zone (parseZoneName)
import Whorlytail.Wire.Accepted (encodeWireAccepted)
import Whorlytail.Wire.Account
  ( WireAccountCommand (..),
    WireSessionDelivery (..),
    parseWireAccountCommand,
  )
import Whorlytail.Wire.Error (encodeWireSession)

-- How the new session reaches the client. A browser has it set as a cookie that scripts cannot read, and
-- other clients (the phone app, tools) get the token in the response, to send as a bearer token.
data SessionDelivery
  = AsToken
  | AsCookie
  deriving (Eq, Show)

data AccountCommand r where
  SignUp :: InviteCode -> Username -> Password -> RequestedZone -> SessionDelivery -> AccountCommand (Either SignUpRejection SessionToken)
  LogIn :: Username -> Password -> SessionDelivery -> AccountCommand (Either LogInRejection SessionToken)
  RequestPasswordReset :: Username -> AccountCommand ()
  CompletePasswordReset :: Text -> Password -> AccountCommand (Either CompletePasswordResetRejection ())
  VerifyEmail :: Text -> AccountCommand (Either VerifyEmailRejection ())

data SomeAccountCommand where
  SomeAccountCommand :: AccountCommand r -> SomeAccountCommand

runAccountCommand ::
  AccountsDb ->
  PasswordHasher ->
  SessionPolicy ->
  Mailer ->
  MailIdentity ->
  MailFileSettings ->
  UTCTime ->
  AccountCommand r ->
  IO (Either PasswordHashingError r)
runAccountCommand db hasher policy mailer identity mailSettings now command = case command of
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
  RequestPasswordReset name@(Username spelled) -> do
    if not (usernameIsValid spelled)
      then pure (Right ())
      else do
        found <- lookupCredentials db name
        case found of
          Nothing -> pure (Right ())
          Just (accountId, _) -> do
            verified <- lookupVerifiedEmail db accountId
            case verified of
              Nothing -> pure (Right ())
              Just address -> do
                raw <- randomToken 32
                beginPasswordReset db accountId (hashToken raw) now (addUTCTime (passwordResetLifetime mailSettings) now)
                sendMail mailer (passwordResetMessage identity address raw)
                pure (Right ())
  CompletePasswordReset _ new | Left tooWeak <- checkPassword new -> pure (Right (Left (ResetPasswordRejected tooWeak)))
  CompletePasswordReset token new -> do
    claimed <- consumePasswordReset db (hashToken token) now
    case claimed of
      Left refusal -> pure (Right (Left refusal))
      Right accountId -> do
        hashed <- hash hasher new
        case hashed of
          Left err -> pure (Left err)
          Right passwordHash -> do
            setPasswordEndingSessions db accountId passwordHash
            pure (Right (Right ()))
  VerifyEmail token -> do
    outcome <- consumeEmailVerification db (hashToken token) now
    pure (Right (either Left (const (Right ())) outcome))

encodeAccountResult :: AccountCommand r -> r -> Value
encodeAccountResult command = case command of
  SignUp {} -> encodeOutcome encodeSignUpRejection encodeSessionToken
  LogIn {} -> encodeOutcome encodeLogInRejection encodeSessionToken
  RequestPasswordReset {} -> const encodeWireAccepted
  CompletePasswordReset {} -> encodeOutcome encodeCompletePasswordResetRejection (const encodeWireAccepted)
  VerifyEmail {} -> encodeOutcome encodeVerifyEmailRejection (const encodeWireAccepted)

encodeSessionToken :: SessionToken -> Value
encodeSessionToken (SessionToken token) = encodeWireSession token

encodeSignUpRejection :: SignUpRejection -> Value
encodeSignUpRejection InviteInvalid = "inviteInvalid"
encodeSignUpRejection UsernameInvalid = "usernameInvalid"
encodeSignUpRejection UsernameTaken = "usernameTaken"
encodeSignUpRejection TimeZoneInvalid = "timeZoneInvalid"
encodeSignUpRejection (SignUpPasswordRejected rejection) = String (renderPasswordRejection rejection)

encodeLogInRejection :: LogInRejection -> Value
encodeLogInRejection InvalidCredentials = "invalidCredentials"

encodeCompletePasswordResetRejection :: CompletePasswordResetRejection -> Value
encodeCompletePasswordResetRejection ResetTokenInvalid = "resetTokenInvalid"
encodeCompletePasswordResetRejection (ResetPasswordRejected rejection) = String (renderPasswordRejection rejection)

encodeVerifyEmailRejection :: VerifyEmailRejection -> Value
encodeVerifyEmailRejection EmailTokenInvalid = "emailTokenInvalid"

parseSomeAccountCommand :: Value -> Parser SomeAccountCommand
parseSomeAccountCommand value = fromWire <$> parseWireAccountCommand value

instance FromJSON SomeAccountCommand where
  parseJSON = parseSomeAccountCommand

fromWire :: WireAccountCommand -> SomeAccountCommand
fromWire = \case
  WireSignUp invite username password zone delivery ->
    SomeAccountCommand
      ( SignUp
          (InviteCode invite)
          (Username username)
          (Password password)
          (RequestedZone zone)
          (fromDelivery delivery)
      )
  WireLogIn username password delivery ->
    SomeAccountCommand (LogIn (Username username) (Password password) (fromDelivery delivery))
  WireRequestPasswordReset username ->
    SomeAccountCommand (RequestPasswordReset (Username username))
  WireCompletePasswordReset token password ->
    SomeAccountCommand (CompletePasswordReset token (Password password))
  WireVerifyEmail token ->
    SomeAccountCommand (VerifyEmail token)

fromDelivery :: WireSessionDelivery -> SessionDelivery
fromDelivery WireAsToken = AsToken
fromDelivery WireAsCookie = AsCookie
