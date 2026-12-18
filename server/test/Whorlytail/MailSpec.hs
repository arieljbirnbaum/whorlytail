{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.MailSpec (tests) where

import Data.IORef (atomicModifyIORef', newIORef, readIORef)
import Data.Text qualified as Text
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, testCase, (@?=))
import Whorlytail.Email (Email (..))
import Whorlytail.Mail (Mailer (..), OutboundMessage (..), newLogMailer)

tests :: TestTree
tests =
  testGroup
    "Log mailer"
    [ testCase "log line names recipient and subject, not the body" logLineWithoutBody
    ]

logLineWithoutBody :: IO ()
logLineWithoutBody = do
  written <- newIORef []
  let mailer = newLogMailer (\line -> atomicModifyIORef' written (\earlier -> (earlier <> [line], ())))
      message =
        OutboundMessage
          { messageTo = Email "user@example.test",
            messageSubject = "Confirm your Whorlytail email",
            messageBody = "secret-token-value\nand more"
          }
  sendMail mailer message
  linesWritten <- readIORef written
  linesWritten @?= ["whorlytail-server: mail to user@example.test: Confirm your Whorlytail email"]
  assertBool "body must not appear in the log line" (not (any (Text.isInfixOf "secret-token-value") linesWritten))
