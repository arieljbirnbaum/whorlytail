{-# LANGUAGE OverloadedStrings #-}

-- Email addresses used by accounts, mail, and config. Kept outside Accounts so Config and Mail
-- can depend on them without breaking the Accounts layering rule.
module Whorlytail.Email
  ( Email (..),
    emailText,
    EmailRejection (..),
    checkEmail,
  )
where

import Data.Text (Text)
import Data.Text qualified as Text
import Whorlytail.AccountRules (emailIsWellFormed, emailMaxLength)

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

checkEmail :: Text -> Either EmailRejection Email
checkEmail raw
  | Text.length trimmed > emailMaxLength = Left EmailTooLong
  | not (emailIsWellFormed trimmed) = Left EmailMalformed
  | otherwise = Right (Email (local <> Text.toLower domain))
  where
    trimmed = Text.strip raw
    (local, domain) = Text.break (== '@') trimmed
