{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Auth
  ( AuthFailure (..),
    Channel (..),
    Presented (..),
    presented,
    sessionFor,
  )
where

import Data.Text (Text)
import Data.Text qualified as Text
import Data.Text.Encoding (encodeUtf8)
import Data.Time (UTCTime)
import Whorlytail.Accounts.Db (AccountsDb)
import Whorlytail.Accounts.Session (Session, SessionFailure (..), authenticate)
import Whorlytail.Accounts.SessionPolicy (SessionPolicy)
import Whorlytail.Accounts.Types (SessionToken (..))
import Whorlytail.Api.SessionCookie (cookieToken)

data AuthFailure
  = MissingAuthorization
  | MalformedAuthorization
  | UnknownSession
  | ExpiredSession
  deriving (Eq, Show)

-- How a request carried its session
data Channel
  = -- Authorization: Bearer. Only the client's own code can add the header.
    ByBearer
  | -- The session cookie, which a browser adds by itself, so these requests need an origin check
    ByCookie
  deriving (Eq, Show)

data Presented = Presented SessionToken Channel

-- The session a request presents. The Authorization header wins: if it is there it is used, and
-- if it is no good the request is refused, whatever the cookies say.
presented :: Maybe Text -> Maybe Text -> Either AuthFailure Presented
presented (Just authorization) _ =
  maybe (Left MalformedAuthorization) (\token -> Right (Presented (SessionToken token) ByBearer)) (Text.stripPrefix "Bearer " authorization)
presented Nothing (Just cookies) =
  maybe (Left MissingAuthorization) (\token -> Right (Presented token ByCookie)) (cookieToken (encodeUtf8 cookies))
presented Nothing Nothing = Left MissingAuthorization

sessionFor :: AccountsDb -> SessionPolicy -> UTCTime -> SessionToken -> IO (Either AuthFailure Session)
sessionFor db policy now token = either (Left . authFailure) Right <$> authenticate db policy now token
  where
    authFailure SessionUnknown = UnknownSession
    authFailure SessionExpired = ExpiredSession
