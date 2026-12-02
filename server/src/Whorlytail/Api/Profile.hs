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
    encodeProfileQueryResult,
  )
where

import Data.Aeson (Object, Value, object, (.:), (.=))
import Data.Aeson.Types (Parser)
import Data.Text (Text)
import Data.Time (UTCTime)
import Whorlytail.Accounts.Db (AccountsDb, lookupCredentials, setAccountTimeZone)
import Whorlytail.Accounts.Password (PasswordHashingError, hashPassword, verifyPassword)
import Whorlytail.Accounts.Session (Session, rotateSessions, sessionAccount, sessionTimeZone, sessionUsername)
import Whorlytail.Accounts.Types
import Whorlytail.Time.Zone (ZoneName, parseZoneName, renderZoneName)

-- The signed-in account's own settings
data ProfileCommand r where
  SetTimeZone :: RequestedZone -> ProfileCommand (Either SetAccountTimeZoneRejection ())
  -- Ends every session of the account and gives the caller a new one
  ChangePassword :: Password -> Password -> ProfileCommand (Either ChangePasswordRejection SessionToken)

data SomeProfileCommand where
  SomeProfileCommand :: ProfileCommand r -> SomeProfileCommand

data ProfileQuery r where
  GetProfile :: ProfileQuery (Username, ZoneName)

data SomeProfileQuery where
  SomeProfileQuery :: ProfileQuery r -> SomeProfileQuery

parseProfileCommand :: Object -> Parser SomeProfileCommand
parseProfileCommand fields = do
  tag <- fields .: "command"
  case tag :: Text of
    "setTimeZone" -> SomeProfileCommand . SetTimeZone . RequestedZone <$> fields .: "timeZone"
    "changePassword" -> do
      current <- Password <$> fields .: "currentPassword"
      new <- Password <$> fields .: "newPassword"
      pure (SomeProfileCommand (ChangePassword current new))
    unknown -> fail ("unknown profile command " <> show unknown)

parseProfileQuery :: Object -> Parser SomeProfileQuery
parseProfileQuery fields = do
  tag <- fields .: "query"
  case tag :: Text of
    "account" -> pure (SomeProfileQuery GetProfile)
    unknown -> fail ("unknown profile query " <> show unknown)

runProfileCommand :: AccountsDb -> UTCTime -> Session -> ProfileCommand r -> IO (Either PasswordHashingError r)
runProfileCommand db now session command = case command of
  SetTimeZone (RequestedZone requested) -> case parseZoneName requested of
    Left _ -> pure (Right (Left AccountTimeZoneInvalid))
    Right zone -> Right . Right <$> setAccountTimeZone db (sessionAccount session) zone
  ChangePassword _ new | Left tooWeak <- checkPassword new -> pure (Right (Left (NewPasswordRejected tooWeak)))
  ChangePassword current new -> do
    stored <- lookupCredentials db (sessionUsername session)
    case fmap (verifyPassword current . snd) stored of
      Nothing -> pure (Right (Left CurrentPasswordWrong))
      Just (Left err) -> pure (Left err)
      Just (Right False) -> pure (Right (Left CurrentPasswordWrong))
      Just (Right True) -> do
        hashed <- hashPassword new
        traverse (fmap Right . rotateSessions db now (sessionAccount session)) hashed

runProfileQuery :: Session -> ProfileQuery r -> r
runProfileQuery session query = case query of
  GetProfile -> (sessionUsername session, sessionTimeZone session)

encodeProfileQueryResult :: ProfileQuery r -> r -> Value
encodeProfileQueryResult query = case query of
  GetProfile -> \(Username name, zone) -> object ["username" .= name, "timeZone" .= renderZoneName zone]
