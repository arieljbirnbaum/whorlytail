module Whorlytail.Accounts.Types
  ( AccountId (..),
    Username (..),
    usernameIsValid,
    PlanId (..),
    PlanName (..),
    PlanSummary (..),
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
  )
where

import Data.ByteString (ByteString)
import Data.Int (Int64)
import Data.Text (Text)
import Data.Text qualified as Text
import Data.UUID.Types (UUID)
import Data.Word (Word32)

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

data PlanSummary = PlanSummary
  { summaryId :: PlanId,
    summaryName :: PlanName,
    summaryCreatedAt :: Text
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
  deriving (Eq, Show)

data LogInRejection = InvalidCredentials
  deriving (Eq, Show)

data CreatePlanRejection = PlanIdTaken
  deriving (Eq, Show)

data RenamePlanRejection = UnknownPlan
  deriving (Eq, Show)
