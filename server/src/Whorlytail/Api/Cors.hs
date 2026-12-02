{-# LANGUAGE OverloadedStrings #-}

-- Cross-origin access for the browser frontend, which is served from another
-- origin than this API (the API has its own host name).
--
-- Exactly one origin is allowed, from configuration; there is no wildcard and
-- no default. That origin may send credentials (the session cookie), which
-- browsers only allow with an exact origin and Access-Control-Allow-Credentials.
module Whorlytail.Api.Cors
  ( cors,
    isAllowedOrigin,
    preflightMaxAgeSeconds,
  )
where

import Data.ByteString (ByteString)
import Data.ByteString.Char8 qualified as Char8
import Data.Text.Encoding (encodeUtf8)
import Network.HTTP.Types (Header, methodOptions, status204)
import Network.Wai (Middleware, mapResponseHeaders, pathInfo, requestHeaders, requestMethod, responseLBS)
import Whorlytail.Config (AllowedOrigin (..))

-- Browsers cap this themselves (Chromium at 2 hours); asking for more is pointless.
preflightMaxAgeSeconds :: Int
preflightMaxAgeSeconds = 7200

-- Whether a request's Origin header is exactly the allowed origin. A missing header is not.
isAllowedOrigin :: AllowedOrigin -> Maybe ByteString -> Bool
isAllowedOrigin (AllowedOrigin allowed) = (== Just (encodeUtf8 allowed))

-- Wrap the whole application, so that its error responses carry the headers too
-- and the frontend can read the typed JSON errors.
--
-- * OPTIONS on /rpc and /query is answered here with 204 and no authentication.
-- * Every other response gets Access-Control-Allow-Origin and
--   Access-Control-Allow-Credentials, but only when the
--   request's Origin is exactly the allowed one. Vary: Origin is always added,
--   so a cache never serves one origin's answer to another.
cors :: AllowedOrigin -> Middleware
cors origin app request respond
  | requestMethod request == methodOptions && pathInfo request `elem` [["rpc"], ["query"]] =
      respond (responseLBS status204 (originHeaders <> preflightHeaders) "")
  | otherwise =
      app request (respond . mapResponseHeaders (<> originHeaders))
  where
    requestOrigin = lookup "Origin" (requestHeaders request)
    fromAllowedOrigin = isAllowedOrigin origin requestOrigin
    originHeaders :: [Header]
    originHeaders = case requestOrigin of
      Just sender
        | fromAllowedOrigin ->
            [ ("Access-Control-Allow-Origin", sender),
              ("Access-Control-Allow-Credentials", "true"),
              -- Without this a script cannot read how long to wait after a 429 or 503
              ("Access-Control-Expose-Headers", "Retry-After"),
              ("Vary", "Origin")
            ]
      _ -> [("Vary", "Origin")]
    preflightHeaders :: [Header]
    preflightHeaders
      | fromAllowedOrigin =
          [ ("Access-Control-Allow-Methods", "POST"),
            ("Access-Control-Allow-Headers", "Content-Type, Authorization"),
            ("Access-Control-Max-Age", Char8.pack (show preflightMaxAgeSeconds))
          ]
      | otherwise = []
