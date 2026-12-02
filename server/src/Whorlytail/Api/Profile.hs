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
import Whorlytail.Accounts.Db (AccountsDb, setAccountTimeZone)
import Whorlytail.Accounts.Session (Session, sessionAccount, sessionTimeZone, sessionUsername)
import Whorlytail.Accounts.Types
import Whorlytail.Time.Zone (ZoneName, parseZoneName, renderZoneName)

-- The signed-in account's own settings
data ProfileCommand r where
  SetTimeZone :: RequestedZone -> ProfileCommand (Either SetAccountTimeZoneRejection ())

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
    unknown -> fail ("unknown profile command " <> show unknown)

parseProfileQuery :: Object -> Parser SomeProfileQuery
parseProfileQuery fields = do
  tag <- fields .: "query"
  case tag :: Text of
    "account" -> pure (SomeProfileQuery GetProfile)
    unknown -> fail ("unknown profile query " <> show unknown)

runProfileCommand :: AccountsDb -> Session -> ProfileCommand r -> IO r
runProfileCommand db session command = case command of
  SetTimeZone (RequestedZone requested) -> case parseZoneName requested of
    Left _ -> pure (Left AccountTimeZoneInvalid)
    Right zone -> Right <$> setAccountTimeZone db (sessionAccount session) zone

runProfileQuery :: Session -> ProfileQuery r -> r
runProfileQuery session query = case query of
  GetProfile -> (sessionUsername session, sessionTimeZone session)

encodeProfileQueryResult :: ProfileQuery r -> r -> Value
encodeProfileQueryResult query = case query of
  GetProfile -> \(Username name, zone) -> object ["username" .= name, "timeZone" .= renderZoneName zone]
