{-# LANGUAGE OverloadedStrings #-}

-- Outbound transactional mail for email verification and password reset.
module Whorlytail.Mail
  ( OutboundMessage (..),
    Mailer (..),
    MailIdentity (..),
    newLogMailer,
    newSmtpMailer,
    verificationMessage,
    passwordResetMessage,
  )
where

import Data.IORef (IORef, atomicModifyIORef')
import Data.Text (Text)
import Data.Text qualified as Text
import Data.Text.Lazy qualified as LazyText
import Network.Mail.Mime (Address (..), simpleMail')
import Network.Mail.SMTP (sendMailWithLoginTLS')
import Network.Socket (PortNumber)
import System.IO (hPutStrLn, stderr)
import Whorlytail.Accounts.Types (Email (..), emailText)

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

newLogMailer :: IORef [OutboundMessage] -> Mailer
newLogMailer sink =
  Mailer
    { sendMail = \message -> do
        atomicModifyIORef' sink (\earlier -> (earlier <> [message], ()))
        hPutStrLn stderr ("whorlytail-server: mail to " <> Text.unpack (emailText (messageTo message)) <> ": " <> Text.unpack (messageSubject message))
    }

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
