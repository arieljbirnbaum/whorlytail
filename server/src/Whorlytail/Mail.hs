{-# LANGUAGE OverloadedStrings #-}

-- Outbound transactional mail for email verification and password reset.
module Whorlytail.Mail
  ( OutboundMessage (..),
    Mailer (..),
    MailIdentity (..),
    newLogMailer,
    newCapturingLogMailer,
    newSmtpMailer,
    verificationMessage,
    passwordResetMessage,
  )
where

import Control.Concurrent.MVar (newMVar, withMVar)
import Data.Text (Text)
import Data.Text qualified as Text
import Data.Text.Lazy qualified as LazyText
import Network.Mail.Mime (Address (..), simpleMail')
import Network.Mail.SMTP (sendMailWithLoginTLS')
import Network.Socket (PortNumber)
import System.IO (IOMode (AppendMode), hPutStr, withFile)
import Whorlytail.Email (Email (..), emailText)

data OutboundMessage = OutboundMessage
  { messageTo :: Email,
    messageSubject :: Text,
    messageBody :: Text
  }
  deriving (Eq, Show)

data MailIdentity = MailIdentity
  { identityFromAddress :: Email,
    identityFromName :: Text,
    identityAppOrigin :: Text
  }
  deriving (Eq, Show)

data Mailer = Mailer
  { sendMail :: OutboundMessage -> IO ()
  }

newLogMailer :: (Text -> IO ()) -> Mailer
newLogMailer writeLine =
  Mailer
    { sendMail = \message -> writeLine (mailLogLine message)
    }

-- Log mailer that also appends the full message to a capture file.
-- The process does not retain messages in memory; the integration harness reads
-- the file for verify/reset tokens. Production leaves the capture path unset.
newCapturingLogMailer :: FilePath -> (Text -> IO ()) -> IO Mailer
newCapturingLogMailer path writeLine = do
  lock <- newMVar ()
  let base = newLogMailer writeLine
  pure
    Mailer
      { sendMail = \message ->
          withMVar lock $ \() -> do
            sendMail base message
            appendCapture path message
      }

mailLogLine :: OutboundMessage -> Text
mailLogLine message =
  "whorlytail-server: mail to "
    <> emailText (messageTo message)
    <> ": "
    <> messageSubject message

appendCapture :: FilePath -> OutboundMessage -> IO ()
appendCapture path message =
  withFile path AppendMode $ \handle ->
    hPutStr
      handle
      ( Text.unpack
          ( Text.unlines (mailLogLine message : Text.lines (messageBody message))
              <> "----\n"
          )
      )

newSmtpMailer :: String -> PortNumber -> String -> String -> MailIdentity -> Mailer
newSmtpMailer host port username password identity =
  Mailer
    { sendMail = \message ->
        sendMailWithLoginTLS'
          host
          port
          username
          password
          ( simpleMail'
              (Address Nothing (emailText (messageTo message)))
              (Address (Just (identityFromName identity)) (emailText (identityFromAddress identity)))
              (messageSubject message)
              (LazyText.fromStrict (messageBody message))
          )
    }

verificationMessage :: MailIdentity -> Email -> Text -> OutboundMessage
verificationMessage identity address token =
  OutboundMessage
    { messageTo = address,
      messageSubject = "Confirm your Whorlytail email",
      messageBody =
        Text.unlines
          [ "Confirm this email address for your Whorlytail account by opening:",
            "",
            identityAppOrigin identity <> "/app/?verify=" <> token,
            "",
            "Or paste this code into the app:",
            token,
            "",
            "If you did not ask for this, ignore the message."
          ]
    }

passwordResetMessage :: MailIdentity -> Email -> Text -> OutboundMessage
passwordResetMessage identity address token =
  OutboundMessage
    { messageTo = address,
      messageSubject = "Reset your Whorlytail password",
      messageBody =
        Text.unlines
          [ "Reset the password for your Whorlytail account by opening:",
            "",
            identityAppOrigin identity <> "/app/?reset=" <> token,
            "",
            "Or paste this code into the app:",
            token,
            "",
            "If you did not ask for this, ignore the message."
          ]
    }
