{-# LANGUAGE OverloadedStrings #-}

-- Email addresses used by accounts, mail, and config. Kept outside Accounts so Config and Mail
-- can depend on them without breaking the Accounts layering rule.
module Whorlytail.Email
  ( Email (..),
    emailText,
    EmailRejection (..),
    checkEmail,
    renderEmailRejection,
  )
where

import Data.Char (isAscii, isControl, isSpace)
import Data.Text (Text)
import Data.Text qualified as Text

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
