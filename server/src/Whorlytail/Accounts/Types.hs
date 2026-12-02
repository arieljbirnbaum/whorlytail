module Whorlytail.Accounts.Types
  ( AccountId (..),
    Username (..),
    usernameIsValid,
    PlanId (..),
    PlanName (..),
    PlanSummary (..),
    RequestedZone (..),
    Password (..),
    InviteCode (..),
    SessionToken (..),
    TokenHash (..),
    PasswordHash (..),
    Argon2Cost (..),
    SignUpRejection (..),
    LogInRejection (..),
    CreatePlanRejection (..),
    RenamePlanRejection (..),
    ChangePasswordRejection (..),
    SetAccountTimeZoneRejection (..),
    SetPlanTimeZoneRejection (..),
    ClearPlanTimeZoneRejection (..),
  )
where

import Data.ByteString (ByteString)
import Data.Int (Int64)
import Data.Text (Text)
import Data.Text qualified as Text
import Data.UUID.Types (UUID)
import Data.Word (Word32)
import Whorlytail.Time.Zone (ZoneName)

newtype AccountId = AccountId Int64
  deriving (Eq, Ord, Show)

newtype Username = Username Text
  deriving (Eq, Ord, Show)

-- Usernames appear verbatim in entity URIs, so they are limited to characters that need no escaping there
usernameIsValid :: Text -> Bool
usernameIsValid name =
  not (Text.null name)
    && Text.length name <= 64
    && Text.all (\c -> (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c `elem` ("._-" :: String)) name

newtype PlanId = PlanId UUID
  deriving (Eq, Ord, Show)

newtype PlanName = PlanName Text
  deriving (Eq, Show)

-- A zone name as a client sent it, before it is checked against the bundled tz database
newtype RequestedZone = RequestedZone Text
  deriving (Eq, Show)

data PlanSummary = PlanSummary
  { summaryId :: PlanId,
    summaryName :: PlanName,
    summaryCreatedAt :: Text,
    -- The plan's own override of the account's zone, if it has one
    summaryTimeZone :: Maybe ZoneName
  }
  deriving (Eq, Show)

newtype Password = Password Text

newtype InviteCode = InviteCode Text

newtype SessionToken = SessionToken Text

newtype TokenHash = TokenHash ByteString
  deriving (Eq)

data Argon2Cost = Argon2Cost
  { iterations :: Word32,
    memoryKiB :: Word32,
    parallelism :: Word32
  }
  deriving (Eq, Show)

data PasswordHash = PasswordHash
  { cost :: Argon2Cost,
    salt :: ByteString,
    digest :: ByteString
  }

data SignUpRejection
  = InviteInvalid
  | UsernameInvalid
  | UsernameTaken
  | TimeZoneInvalid
  deriving (Eq, Show)

data LogInRejection = InvalidCredentials
  deriving (Eq, Show)

data CreatePlanRejection = PlanIdTaken
  deriving (Eq, Show)

data RenamePlanRejection = UnknownPlan
  deriving (Eq, Show)

data ChangePasswordRejection = CurrentPasswordWrong
  deriving (Eq, Show)

data SetAccountTimeZoneRejection = AccountTimeZoneInvalid
  deriving (Eq, Show)

data SetPlanTimeZoneRejection
  = PlanTimeZoneInvalid
  | PlanTimeZoneUnknownPlan
  deriving (Eq, Show)

data ClearPlanTimeZoneRejection = ClearPlanTimeZoneUnknownPlan
  deriving (Eq, Show)
