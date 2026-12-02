module Whorlytail.Accounts.Types
  ( AccountId (..),
    Username (..),
    Password (..),
    InviteCode (..),
    SessionToken (..),
    TokenHash (..),
    PasswordHash (..),
    Argon2Cost (..),
    SignUpRejection (..),
    LogInRejection (..),
  )
where

import Data.ByteString (ByteString)
import Data.Int (Int64)
import Data.Text (Text)
import Data.Word (Word32)

newtype AccountId = AccountId Int64
  deriving (Eq, Ord, Show)

newtype Username = Username Text
  deriving (Eq, Ord, Show)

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
  | UsernameTaken
  deriving (Eq, Show)

data LogInRejection = InvalidCredentials
  deriving (Eq, Show)
