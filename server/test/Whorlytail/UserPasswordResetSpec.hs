{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.UserPasswordResetSpec (tests) where

import Data.Aeson (Value (..), decode, encode, object, (.=))
import Data.IORef (atomicModifyIORef', readIORef)
import Data.List.NonEmpty (NonEmpty ((:|)))
import Data.Text (Text)
import Data.Text qualified as Text
import Data.Text.Encoding (encodeUtf8)
import Network.HTTP.Types (Header, methodPost, statusCode)
import Network.Wai (Application, defaultRequest, requestHeaders, requestMethod)
import Network.Wai.Test (SRequest (..), SResponse (..), runSession, setPath, simpleBody, simpleStatus, srequest)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Whorlytail.Accounts.Db (lookupCredentials)
import Whorlytail.Accounts.Password (verifyPassword)
import Whorlytail.Accounts.Types (Password (..), Username (..), emailText)
import Whorlytail.Api.Handlers (application)
import Whorlytail.Config (AllowedOrigins (..))
import Whorlytail.Mail (OutboundMessage (..), messageBody, messageTo)
import Whorlytail.TestAccounts

tests :: TestTree
tests =
  testGroup
    "User password reset"
    [ testCase "verified email then reset changes the password and ends sessions" resetAfterVerifiedEmail,
      testCase "requestPasswordReset is opaque when there is no verified email" opaqueWithoutEmail
    ]

origin :: AllowedOrigins
origin = AllowedOrigins ("https://whorlytail.test" :| [])

withApp :: (Application -> TestServer -> IO a) -> IO a
withApp action = withTestServer $ \testServer ->
  action (application (testEnv testServer origin)) testServer

jsonHeaders :: [Header]
jsonHeaders = [("Content-Type", "application/json")]

bearerHeader :: Text -> [Header]
bearerHeader token = [("Authorization", "Bearer " <> encodeUtf8 token)]

post :: Application -> [Header] -> Value -> IO SResponse
post app headers body =
  runSession
    ( srequest
        SRequest
          { simpleRequest = setPath defaultRequest {requestMethod = methodPost, requestHeaders = headers} "/rpc",
            simpleRequestBody = encode body
          }
    )
    app

jsonEq :: Value -> SResponse -> IO ()
jsonEq expected response = case decode (simpleBody response) of
  Just value -> value @?= expected
  Nothing -> assertFailure ("expected JSON, got " <> show (simpleBody response))

statusOk :: SResponse -> IO ()
statusOk response = statusCode (simpleStatus response) @?= 200

tokenFromMail :: OutboundMessage -> IO Text
tokenFromMail message =
  case filter looksLikeToken (Text.lines (messageBody message)) of
    (token : _) -> pure token
    _ -> assertFailure ("mail body has no token: " <> Text.unpack (messageBody message))
  where
    looksLikeToken line =
      Text.length line >= 20
        && not (Text.any (== ' ') line)
        && not (Text.isPrefixOf "http" line)
        && not (Text.isPrefixOf "Confirm" line)
        && not (Text.isPrefixOf "Reset" line)
        && not (Text.isPrefixOf "Or paste" line)
        && not (Text.isPrefixOf "If you" line)
        && not (Text.null line)

clearMail :: TestServer -> IO ()
clearMail server = atomicModifyIORef' (testMailSink server) (\_ -> ([], ()))

resetAfterVerifiedEmail :: IO ()
resetAfterVerifiedEmail = withApp $ \app testServer -> do
  (token, _) <- signUpBearer testServer "ada"
  let auth = jsonHeaders <> bearerHeader token
  change <-
    post
      app
      auth
      (object ["profile" .= object ["command" .= ("requestEmailChange" :: Text), "email" .= ("ada@example.com" :: Text)]])
  statusOk change
  jsonEq (object ["accepted" .= Null]) change
  mail <- readIORef (testMailSink testServer)
  verifyToken <- case mail of
    [message] -> do
      emailText (messageTo message) @?= "ada@example.com"
      tokenFromMail message
    other -> assertFailure ("expected one verification mail, got " <> show (length other))
  verify <-
    post
      app
      jsonHeaders
      (object ["account" .= object ["command" .= ("verifyEmail" :: Text), "token" .= verifyToken]])
  statusOk verify
  jsonEq (object ["accepted" .= Null]) verify
  clearMail testServer
  requestReset <-
    post
      app
      jsonHeaders
      (object ["account" .= object ["command" .= ("requestPasswordReset" :: Text), "username" .= ("ada" :: Text)]])
  statusOk requestReset
  jsonEq (object ["accepted" .= Null]) requestReset
  resetMail <- readIORef (testMailSink testServer)
  resetToken <- case resetMail of
    [message] -> tokenFromMail message
    other -> assertFailure ("expected one reset mail, got " <> show (length other))
  completed <-
    post
      app
      jsonHeaders
      ( object
          [ "account"
              .= object
                [ "command" .= ("completePasswordReset" :: Text),
                  "token" .= resetToken,
                  "newPassword" .= ("a brand new password" :: Text)
                ]
          ]
      )
  statusOk completed
  jsonEq (object ["accepted" .= Null]) completed
  stored <- lookupCredentials (testAccounts testServer) (Username "ada") >>= maybe (assertFailure "account missing") (pure . snd)
  either (assertFailure . show) (@?= True) (verifyPassword (Password "a brand new password") stored)
  either (assertFailure . show) (@?= False) (verifyPassword (Password "pw") stored)

opaqueWithoutEmail :: IO ()
opaqueWithoutEmail = withApp $ \app testServer -> do
  _ <- signUpBearer testServer "bob"
  requestReset <-
    post
      app
      jsonHeaders
      (object ["account" .= object ["command" .= ("requestPasswordReset" :: Text), "username" .= ("bob" :: Text)]])
  statusOk requestReset
  jsonEq (object ["accepted" .= Null]) requestReset
  mail <- readIORef (testMailSink testServer)
  assertBool "no mail without a verified address" (null mail)
  unknown <-
    post
      app
      jsonHeaders
      (object ["account" .= object ["command" .= ("requestPasswordReset" :: Text), "username" .= ("nobody" :: Text)]])
  statusOk unknown
  jsonEq (object ["accepted" .= Null]) unknown
