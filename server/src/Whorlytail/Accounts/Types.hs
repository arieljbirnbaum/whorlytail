{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Accounts.Types
  ( AccountId (..),
    Username (..),
    usernameIsValid,
    PlanId (..),
    PlanName (..),
    PlanSummary (..),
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
    DeleteAccountRejection (..),
    Email (..),
    emailText,
    EmailRejection (..),
    checkEmail,
    renderEmailRejection,
    RequestEmailChangeRejection (..),
    VerifyEmailRejection (..),
    CompletePasswordResetRejection (..),
    AccountEmail (..),
    RowsDeleted (..),
  )
where

import Data.ByteString (ByteString)
import Data.Char (isAscii, isControl, isSpace)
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

data PasswordRejection
  = PasswordTooShort
  | PasswordTooLong
  deriving (Eq, Show)

-- A new password has at least 8 and at most 255 characters, counted as Unicode code points. The most
-- bounds what hashing one may cost. There are no rules on what the characters are (OWASP, NIST 800-63B).
checkPassword :: Password -> Either PasswordRejection ()
checkPassword (Password plain)
  | Text.length plain < 8 = Left PasswordTooShort
  | Text.length plain > 255 = Left PasswordTooLong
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

-- An email address as stored and compared. Case of the domain is folded to lowercase; the local
-- part is kept as sent (except surrounding whitespace, which is stripped at check time).
newtype Email = Email Text
  deriving (Eq, Ord, Show)

emailText :: Email -> Text
emailText (Email address) = address

data EmailRejection
  = EmailMalformed
  | EmailTooLong
  deriving (Eq, Show)

-- At most 254 characters (common SMTP limit), one @, non-empty local and domain, domain has a
-- dot, printable ASCII only. No attempt to enforce the full addr-spec grammar.
checkEmail :: Text -> Either EmailRejection Email
checkEmail raw =
  let trimmed = Text.strip raw
      (local, afterAt) = Text.break (== '@') trimmed
      domain = Text.drop 1 afterAt
      folded = local <> "@" <> Text.toLower domain
   in if Text.length trimmed > 254
        then Left EmailTooLong
        else
          if Text.null local
            || Text.null domain
            || Text.length (Text.filter (== '@') trimmed) /= 1
            || not (Text.any (== '.') domain)
            || Text.any (\c -> isSpace c || isControl c || not (isAscii c)) trimmed
            then Left EmailMalformed
            else Right (Email folded)

renderEmailRejection :: EmailRejection -> Text
renderEmailRejection EmailMalformed = "emailMalformed"
renderEmailRejection EmailTooLong = "emailTooLong"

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
