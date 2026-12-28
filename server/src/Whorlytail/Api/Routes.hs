{-# LANGUAGE OverloadedStrings #-}
{-# LANGUAGE DataKinds #-}
{-# LANGUAGE FlexibleInstances #-}
{-# LANGUAGE MultiParamTypeClasses #-}
{-# LANGUAGE ScopedTypeVariables #-}
{-# LANGUAGE TypeFamilies #-}
{-# LANGUAGE TypeOperators #-}

module Whorlytail.Api.Routes
  ( Api,
    api,
    PostedBody (..),
    RawBody,
    Replied,
  )
where

import Control.Monad.IO.Class (liftIO)
import Data.Aeson (Value)
import Data.ByteString (ByteString)
import Data.ByteString.Lazy qualified as LazyByteString
import Data.Proxy (Proxy (..))
import Data.Text (Text)
import Network.HTTP.Types (hContentType)
import Network.Socket (SockAddr)
import Network.Wai (remoteHost, requestHeaders)
import Servant.API (GetNoContent, Header, Header', Headers, JSON, Optional, Post, Strict, (:<|>), (:>))
import Servant.Server (HasServer (..), ServerT)
import Servant.Server.Internal (addBodyCheck, delayedFailFatal, withRequest)
import Whorlytail.Api.Errors
  ( ApiError (PayloadTooLarge),
    BoundedBody (..),
    maxRequestBodyBytes,
    readRequestBodyBounded,
    toServerError,
  )

-- The Authorization header is extracted first, but Servant would still parse a
-- JSON ReqBody before the handler ran. RawBody gives us the bytes and the
-- Content-Type so handlers can authenticate, then check the media type, then parse.
data RawBody

data PostedBody = PostedBody
  { postedContentType :: Maybe ByteString,
    postedBytes :: LazyByteString.ByteString,
    -- The other end of the connection, and the CF-Connecting-IP header if the request has one
    postedPeer :: SockAddr,
    postedClaimedAddress :: Maybe ByteString,
    -- The Origin header, if the request has one
    postedOrigin :: Maybe ByteString
  }

-- A response that may set the session cookie
type Replied = Headers '[Header "Set-Cookie" Text] Value

-- /health answers 204 without a session, for whatever supervises the process. It reads no data.
type Api =
  Header' '[Optional, Strict] "Authorization" Text
    :> Header' '[Optional, Strict] "Cookie" Text
    :> ( "rpc" :> RawBody :> Post '[JSON] Replied
           :<|> "query" :> RawBody :> Post '[JSON] Value
       )
    :<|> "health" :> GetNoContent

api :: Proxy Api
api = Proxy

instance (HasServer api context) => HasServer (RawBody :> api) context where
  type ServerT (RawBody :> api) m = PostedBody -> ServerT api m

  hoistServerWithContext _ context nt server =
    hoistServerWithContext (Proxy :: Proxy api) context nt . server

  route _ context subserver =
    route (Proxy :: Proxy api) context $
      addBodyCheck subserver (pure ()) (const readBody)
    where
      readBody =
        withRequest $ \request -> do
          outcome <- liftIO (readRequestBodyBounded maxRequestBodyBytes request)
          case outcome of
            BodyTooLarge -> delayedFailFatal (toServerError PayloadTooLarge)
            BodyWithinLimit bytes ->
              pure
                PostedBody
                  { postedContentType = lookup hContentType (requestHeaders request),
                    postedBytes = bytes,
                    postedPeer = remoteHost request,
                    postedClaimedAddress = lookup "CF-Connecting-IP" (requestHeaders request),
                    postedOrigin = lookup "Origin" (requestHeaders request)
                  }
