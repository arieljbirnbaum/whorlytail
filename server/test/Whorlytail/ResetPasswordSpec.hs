{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.ResetPasswordSpec (tests) where

import Data.Maybe (isNothing)
import Data.Text (Text)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Whorlytail.Accounts.Db (lookupCredentials, lookupSession)
import Whorlytail.Accounts.Password (hashPassword, verifyPassword)
import Whorlytail.Accounts.Session (Session, resetPassword, sessionAccount, startSession)
import Whorlytail.Accounts.Token (hashToken)
import Whorlytail.Accounts.Types
import Whorlytail.TestAccounts

tests :: TestTree
tests =
  testGroup
    "Resetting a password"
    [ testCase "the new hash is stored and every session of the account ends" passwordChangesAndSessionsEnd,
      testCase "other accounts keep their password and sessions" otherAccountsAreUntouched,
      testCase "an unknown name has nothing to reset" unknownNameHasNoCredentials
    ]

moreSession :: TestServer -> Session -> IO SessionToken
moreSession server session = do
  now <- testClock server
  startSession (testAccounts server) testPolicy now (sessionAccount session)

lookupByToken :: TestServer -> SessionToken -> IO Bool
lookupByToken server (SessionToken token) =
  maybe False (const True) <$> lookupSession (testAccounts server) (hashToken token)

hashFor :: Text -> IO PasswordHash
hashFor plain = hashPassword (Password plain) >>= either (assertFailure . show) pure

passwordChangesAndSessionsEnd :: IO ()
passwordChangesAndSessionsEnd = withTestServer $ \server -> do
  (firstRaw, session) <- signUpBearer server "ada"
  secondToken <- moreSession server session
  let firstToken = SessionToken firstRaw
  newHash <- hashFor "a long enough password"
  resetPassword (testAccounts server) (sessionAccount session) newHash
  lookupByToken server firstToken >>= assertBool "the sign-up session should be gone" . not
  lookupByToken server secondToken >>= assertBool "the second session should be gone" . not
  stored <- lookupCredentials (testAccounts server) (Username "ada") >>= maybe (assertFailure "account should remain") (pure . snd)
  either (assertFailure . show) (@?= True) (verifyPassword (Password "a long enough password") stored)
  either (assertFailure . show) (@?= False) (verifyPassword (Password "pw") stored)

otherAccountsAreUntouched :: IO ()
otherAccountsAreUntouched = withTestServer $ \server -> do
  (_, ada) <- signUpBearer server "ada"
  (bobRaw, _) <- signUpBearer server "bob"
  newHash <- hashFor "ada's new password"
  resetPassword (testAccounts server) (sessionAccount ada) newHash
  lookupByToken server (SessionToken bobRaw) >>= assertBool "bob's session should remain"
  stored <- lookupCredentials (testAccounts server) (Username "bob") >>= maybe (assertFailure "bob should remain") (pure . snd)
  either (assertFailure . show) (@?= True) (verifyPassword (Password "pw") stored)

unknownNameHasNoCredentials :: IO ()
unknownNameHasNoCredentials = withTestServer $ \server -> do
  found <- lookupCredentials (testAccounts server) (Username "nobody")
  assertBool "an unknown name has no credentials" (isNothing found)
