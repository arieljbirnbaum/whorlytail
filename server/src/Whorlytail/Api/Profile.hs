{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Profile
  ( ProfileCommand (..),
    SomeProfileCommand (..),
    ProfileQuery (..),
    SomeProfileQuery (..),
    parseProfileCommand,
    parseProfileQuery,
    runProfileCommand,
    runProfileQuery,
    applyAccountTimeZone,
    profileFacts,
    encodeProfileQueryResult,
  )
where

import Data.Aeson (Object, Value (..), object, (.:), (.=))
import Data.Aeson.Types (Parser)
import Data.Text (Text)
import Data.Time (UTCTime, addUTCTime)
import Database.SQLite.Simple (Connection)
import Whorlytail.Accounts.Db
  ( AccountsDb,
    WriteEffect (..),
    accountIdForVerifiedEmail,
    beginEmailVerification,
    lookupAccountEmail,
    lookupCredentials,
    setAccountTimeZone,
    setAccountTimeZoneOn,
  )
import Whorlytail.Accounts.Password (PasswordHashingError)
import Whorlytail.Accounts.PasswordHasher (PasswordHasher (..))
import Whorlytail.Accounts.Session (Session, rotateSessions, sessionAccount, sessionTimeZone, sessionUsername)
import Whorlytail.Accounts.Token (hashToken, randomToken)
import Whorlytail.Accounts.Types
import Whorlytail.Api.Conditional (workingDataFields)
import Whorlytail.Api.Errors (ApiError (..))
import Whorlytail.Config (MailFileSettings (..))
import Whorlytail.Json (unexpectedFields)
import Whorlytail.Mail (MailIdentity, Mailer (..), verificationMessage)
import Whorlytail.Time.Zone (ZoneName, parseZoneName, renderZoneName)

-- The signed-in account's own settings
data ProfileCommand r where
  SetTimeZone :: RequestedZone -> ProfileCommand (Either SetAccountTimeZoneRejection ())
  -- Ends every session of the account and gives the caller a new one
  ChangePassword :: Password -> Password -> ProfileCommand (Either ChangePasswordRejection SessionToken)
  RequestEmailChange :: Text -> ProfileCommand (Either RequestEmailChangeRejection ())

data SomeProfileCommand where
  SomeProfileCommand :: ProfileCommand r -> SomeProfileCommand

data ProfileQuery r where
  GetProfile :: ProfileQuery (Username, ZoneName, Maybe AccountEmail)

data SomeProfileQuery where
  SomeProfileQuery :: ProfileQuery r -> SomeProfileQuery

parseProfileCommand :: Object -> Parser SomeProfileCommand
parseProfileCommand fields = do
  tag <- fields .: "command"
  case tag :: Text of
    "setTimeZone" -> do
      unexpectedFields (["command", "timeZone"] <> workingDataFields) fields
      SomeProfileCommand . SetTimeZone . RequestedZone <$> fields .: "timeZone"
    "changePassword" -> do
      unexpectedFields ["command", "currentPassword", "newPassword"] fields
      current <- Password <$> fields .: "currentPassword"
      new <- Password <$> fields .: "newPassword"
      pure (SomeProfileCommand (ChangePassword current new))
    "requestEmailChange" -> do
      unexpectedFields ["command", "email"] fields
      SomeProfileCommand . RequestEmailChange <$> fields .: "email"
    unknown -> fail ("unknown profile command " <> show unknown)

parseProfileQuery :: Object -> Parser SomeProfileQuery
parseProfileQuery fields = do
  unexpectedFields ["query", "version"] fields
  tag <- fields .: "query"
  case tag :: Text of
    "account" -> pure (SomeProfileQuery GetProfile)
    unknown -> fail ("unknown profile query " <> show unknown)

runProfileCommand ::
  AccountsDb ->
  PasswordHasher ->
  Mailer ->
  MailIdentity ->
  MailFileSettings ->
  UTCTime ->
  Session ->
  ProfileCommand r ->
  IO (Either PasswordHashingError r)
runProfileCommand db hasher mailer identity mailSettings now session command = case command of
  SetTimeZone (RequestedZone requested) -> case parseZoneName requested of
    Left _ -> pure (Right (Left AccountTimeZoneInvalid))
    Right zone -> Right . Right <$> setAccountTimeZone db (sessionAccount session) zone
  ChangePassword _ new | Left tooWeak <- checkPassword new -> pure (Right (Left (NewPasswordRejected tooWeak)))
  ChangePassword current new -> do
    stored <- lookupCredentials db (sessionUsername session)
    case stored of
      Nothing -> pure (Right (Left CurrentPasswordWrong))
      Just (_, storedHash) -> do
        verified <- verify hasher current storedHash
        case verified of
          Left err -> pure (Left err)
          Right False -> pure (Right (Left CurrentPasswordWrong))
          Right True -> do
            hashed <- hash hasher new
            traverse (fmap Right . rotateSessions db now (sessionAccount session)) hashed
  RequestEmailChange raw -> case checkEmail raw of
    Left rejection -> pure (Right (Left (EmailAddressRejected rejection)))
    Right address -> do
      taken <- accountIdForVerifiedEmail db address
      case taken of
        Just other | other /= sessionAccount session -> pure (Right (Left EmailAddressTaken))
        _ -> do
          current <- lookupAccountEmail db (sessionAccount session)
          case current of
            Just (AccountEmail existing) | existing == address -> pure (Right (Right ()))
            _ -> do
              rawToken <- randomToken 32
              beginEmailVerification
                db
                (sessionAccount session)
                address
                (hashToken rawToken)
                now
                (addUTCTime (emailVerificationLifetime mailSettings) now)
              sendMail mailer (verificationMessage identity address rawToken)
              pure (Right (Right ()))

runProfileQuery :: Session -> Maybe AccountEmail -> ProfileQuery r -> r
runProfileQuery session email query = case query of
  GetProfile -> profileFacts GetProfile (sessionUsername session) (sessionTimeZone session) email

profileFacts :: ProfileQuery r -> Username -> ZoneName -> Maybe AccountEmail -> r
profileFacts GetProfile name zone email = (name, zone, email)

-- Runs inside the account transaction that checks the key and the revision.
applyAccountTimeZone :: Connection -> AccountId -> RequestedZone -> IO (Either ApiError WriteEffect)
applyAccountTimeZone conn account (RequestedZone requested) = case parseZoneName requested of
  Left _ -> pure (Left (SetAccountTimeZoneRefused AccountTimeZoneInvalid))
  Right zone -> do
    setAccountTimeZoneOn conn account zone
    pure (Right WriteChanged)

encodeProfileQueryResult :: ProfileQuery r -> r -> Value
encodeProfileQueryResult query = case query of
  GetProfile -> \(Username name, zone, email) ->
    object
      [ "username" .= name,
        "timeZone" .= renderZoneName zone,
        "email" .= encodeEmail email
      ]

encodeEmail :: Maybe AccountEmail -> Value
encodeEmail Nothing = Null
encodeEmail (Just (AccountEmail address)) =
  object ["address" .= emailText address, "verified" .= True]
