{-# LANGUAGE OverloadedStrings #-}

-- What a username, a new password and an email address may be. The server applies these rules, and
-- the wire export publishes them, so that a client can check a form before it sends it.
module Whorlytail.AccountRules
  ( usernameIsValid,
    usernameExpression,
    usernameMaxLength,
    passwordMinLength,
    passwordMaxLength,
    emailMaxLength,
    emailIsWellFormed,
    emailExpression,
  )
where

import Data.Char (GeneralCategory (..), generalCategory, isAscii, isControl, isSpace)
import Data.Text (Text)
import Data.Text qualified as Text

usernameMaxLength :: Int
usernameMaxLength = 64

usernameEdgeSpace :: Char -> Bool
usernameEdgeSpace c = isSpace c || generalCategory c `elem` [LineSeparator, ParagraphSeparator]

usernameIsValid :: Text -> Bool
usernameIsValid name =
  not (Text.null name)
    && Text.length name <= usernameMaxLength
    && not (Text.any isControl name)
    && not (maybe False (usernameEdgeSpace . fst) (Text.uncons name))
    && not (maybe False (usernameEdgeSpace . snd) (Text.unsnoc name))

-- The ECMA-262 form of 'usernameIsValid', with the Unicode flag so that lengths count code points
usernameExpression :: Text
usernameExpression =
  "^(?!\\p{White_Space})(?![\\s\\S]*\\p{White_Space}$)[^\\p{Cc}\\p{Cs}]{1,"
    <> Text.pack (show usernameMaxLength)
    <> "}$"

-- Lengths count Unicode code points. The most bounds what hashing a password may cost. There are no
-- rules on what the characters are (OWASP, NIST 800-63B).
passwordMinLength :: Int
passwordMinLength = 8

passwordMaxLength :: Int
passwordMaxLength = 255

-- A common SMTP limit
emailMaxLength :: Int
emailMaxLength = 254

-- One @, non-empty local and domain, domain has a dot, printable ASCII only. No attempt to enforce the
-- full addr-spec grammar.
emailIsWellFormed :: Text -> Bool
emailIsWellFormed address =
  not (Text.null local)
    && not (Text.null domain)
    && Text.length (Text.filter (== '@') address) == 1
    && Text.any (== '.') domain
    && not (Text.any (\c -> isSpace c || isControl c || not (isAscii c)) address)
  where
    (local, afterAt) = Text.break (== '@') address
    domain = Text.drop 1 afterAt

-- The ECMA-262 form of 'emailIsWellFormed'
emailExpression :: Text
emailExpression = "^" <> notAt <> "+@" <> notAt <> "*\\." <> notAt <> "*$"
  where
    notAt = "[\\x21-\\x3f\\x41-\\x7e]"
