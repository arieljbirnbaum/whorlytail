{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Accounts.Types
  ( AccountId (..),
    Username (..),
    usernameIsValid,
    PlanId (..),
    PlanName (..),
    PlanSummary (..),
    PlanStorage (..),
    RequestedZone (..),
    Password (..),
    PasswordRejection (..),
    checkPassword,
    renderPasswordRejection,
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
    SetPlanAccentRejection (..),
    ClearPlanAccentRejection (..),
    DeletePlanRejection (..),
    DeleteAccountRejection (..),
    Email (..),
    emailText,
    EmailRejection (..),
    checkEmail,
    RequestEmailChangeRejection (..),
    VerifyEmailRejection (..),
    CompletePasswordResetRejection (..),
    AccountEmail (..),
    RowsDeleted (..),
  )
where

import Data.ByteString (ByteString)
import Data.Int (Int64)
import Data.Text (Text)
import Data.Text qualified as Text
import Data.UUID.Types (UUID)
import Data.Word (Word32)
import Whorlytail.AccountRules (passwordMaxLength, passwordMinLength, usernameIsValid)
import Whorlytail.Email
  ( Email (..),
    EmailRejection (..),
    checkEmail,
    emailText,
  )
import Whorlytail.PlanAccent (PlanAccent)
import Whorlytail.Time.Zone (ZoneName)

newtype AccountId = AccountId Int64
  deriving (Eq, Ord, Show)

newtype Username = Username Text
  deriving (Eq, Ord, Show)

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
    summaryTimeZone :: Maybe ZoneName,
    summaryAccent :: Maybe PlanAccent
  }
  deriving (Eq, Show)

newtype Password = Password Text

data PasswordRejection
  = PasswordTooShort
  | PasswordTooLong
  deriving (Eq, Show)

checkPassword :: Password -> Either PasswordRejection ()
checkPassword (Password plain)
  | Text.length plain < passwordMinLength = Left PasswordTooShort
  | Text.length plain > passwordMaxLength = Left PasswordTooLong
  | otherwise = Right ()

renderPasswordRejection :: PasswordRejection -> Text
renderPasswordRejection PasswordTooShort = "passwordTooShort"
renderPasswordRejection PasswordTooLong = "passwordTooLong"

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
  deriving (Eq)

data SignUpRejection
  = InviteInvalid
  | UsernameInvalid
  | UsernameTaken
  | TimeZoneInvalid
  | SignUpPasswordRejected PasswordRejection
  deriving (Eq, Show)

data LogInRejection = InvalidCredentials
  deriving (Eq, Show)

data CreatePlanRejection = PlanIdTaken
  deriving (Eq, Show)

data RenamePlanRejection = UnknownPlan
  deriving (Eq, Show)

data ChangePasswordRejection
  = CurrentPasswordWrong
  | NewPasswordRejected PasswordRejection
  deriving (Eq, Show)

data RequestEmailChangeRejection
  = EmailAddressRejected EmailRejection
  | EmailAddressTaken
  deriving (Eq, Show)

data VerifyEmailRejection = EmailTokenInvalid
  deriving (Eq, Show)

data CompletePasswordResetRejection
  = ResetTokenInvalid
  | ResetPasswordRejected PasswordRejection
  deriving (Eq, Show)

-- What the profile query shows for email: only a verified address, or nothing.
data AccountEmail = AccountEmail Email
  deriving (Eq, Show)

data SetAccountTimeZoneRejection = AccountTimeZoneInvalid
  deriving (Eq, Show)

data SetPlanTimeZoneRejection
  = PlanTimeZoneInvalid
  | PlanTimeZoneUnknownPlan
  deriving (Eq, Show)

data ClearPlanTimeZoneRejection = ClearPlanTimeZoneUnknownPlan
  deriving (Eq, Show)

data SetPlanAccentRejection = PlanAccentUnknownPlan
  deriving (Eq, Show)

data ClearPlanAccentRejection = ClearPlanAccentUnknownPlan
  deriving (Eq, Show)

data DeletePlanRejection = DeletePlanUnknownPlan
  deriving (Eq, Show)

data PlanStorage = PlanStorage
  { storedPlan :: PlanId,
    storedGeneration :: Maybe Text
  }
  deriving (Eq, Show)

data DeleteAccountRejection = NoSuchAccount
  deriving (Eq, Show)

-- What the accounts database held about an account that was deleted. Invites are counted when
-- the account redeemed them: an invite does not record who issued it.
data RowsDeleted = RowsDeleted
  { sessionsDeleted :: Int,
    plansDeleted :: Int,
    invitesDeleted :: Int
  }
  deriving (Eq, Show)
