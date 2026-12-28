{-# LANGUAGE DeriveAnyClass #-}
{-# LANGUAGE DerivingStrategies #-}
{-# LANGUAGE OverloadedStrings #-}

-- | The samples in @wire/fixtures/account-rules.json@. Clients judge them by the published rules, so
-- the server has to agree.
module Whorlytail.AccountRulesSpec (tests) where

import Data.Aeson (FromJSON, Value (..), eitherDecodeFileStrict)
import Data.Foldable (for_)
import Data.Text (Text)
import Data.Text qualified as Text
import GHC.Generics (Generic)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertEqual, assertFailure, testCase)
import Whorlytail.Accounts.Types (Password (..), checkEmail, checkPassword, usernameIsValid)
import Whorlytail.Accounts.Types qualified as Accounts
import Whorlytail.Api.RejectionName (requestEmailChangeRejectionName, signUpRejectionName)
import Whorlytail.Wire.Rejection (encodeRejectionName)

data Sample = Sample
  { value :: Text,
    rejected :: Value
  }
  deriving stock (Generic)
  deriving anyclass (FromJSON)

data Samples = Samples
  { username :: [Sample],
    password :: [Sample],
    email :: [Sample]
  }
  deriving stock (Generic)
  deriving anyclass (FromJSON)

tests :: TestTree
tests =
  testGroup
    "Account rules"
    [ testCase "usernames" (judge username usernameRejection),
      testCase "passwords" (judge password passwordRejection),
      testCase "email addresses" (judge email emailRejection)
    ]

judge :: (Samples -> [Sample]) -> (Text -> Value) -> IO ()
judge field rejectionOf = do
  decoded <- eitherDecodeFileStrict "../wire/fixtures/account-rules.json"
  samples <- either assertFailure pure decoded
  for_ (field samples) $ \sample ->
    assertEqual (Text.unpack (value sample)) (rejected sample) (rejectionOf (value sample))

usernameRejection :: Text -> Value
usernameRejection name
  | usernameIsValid name = Null
  | otherwise = encodeRejectionName (signUpRejectionName Accounts.UsernameInvalid)

passwordRejection :: Text -> Value
passwordRejection =
  either (encodeRejectionName . signUpRejectionName . Accounts.SignUpPasswordRejected) (const Null)
    . checkPassword
    . Password

emailRejection :: Text -> Value
emailRejection =
  either (encodeRejectionName . requestEmailChangeRejectionName . Accounts.EmailAddressRejected) (const Null)
    . checkEmail
