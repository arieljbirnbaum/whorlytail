{-# LANGUAGE OverloadedStrings #-}

-- | The published form of 'Whorlytail.AccountRules', for clients that check a form before they send it.
module Whorlytail.Wire.AccountRules
  ( accountRulesValue,
  )
where

import Data.Aeson (Value, object, (.=))
import Whorlytail.AccountRules
  ( emailExpression,
    emailMaxLength,
    passwordMaxLength,
    passwordMinLength,
    usernameExpression,
  )

accountRulesValue :: Value
accountRulesValue =
  object
    [ "username" .= object ["pattern" .= usernameExpression],
      "password" .= object ["minLength" .= passwordMinLength, "maxLength" .= passwordMaxLength],
      "email" .= object ["pattern" .= emailExpression, "maxLength" .= emailMaxLength]
    ]
