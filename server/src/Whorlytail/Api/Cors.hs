{-# LANGUAGE OverloadedStrings #-}

-- Cross-origin access for the browser frontend, which is served from another
-- origin than this API (the API has its own host name).
--
-- Exactly one origin is allowed, from configuration; there is no wildcard and
-- no default. Credentials (cookies) are not allowed: the frontend sends its
-- bearer token in the Authorization header, which CORS permits without them.
module Whorlytail.Api.Cors
  ( cors,
    preflightMaxAgeSeconds,
  )
where

import Data.ByteString.Char8 qualified as Char8
import Data.Text.Encoding (encodeUtf8)
import Network.HTTP.Types (Header, methodOptions, status204)
import Network.Wai (Middleware, mapResponseHeaders, pathInfo, requestHeaders, requestMethod, responseLBS)
import Whorlytail.Config (AllowedOrigin (..))

-- Browsers cap this themselves (Chromium at 2 hours); asking for more is pointless.
preflightMaxAgeSeconds :: Int
preflightMaxAgeSeconds = 7200

-- Wrap the whole application, so that its error responses carry the headers too
-- and the frontend can read the typed JSON errors.
--
-- * OPTIONS on /rpc and /query is answered here with 204 and no authentication.
-- * Every other response gets Access-Control-Allow-Origin, but only when the
--   request's Origin is exactly the allowed one. Vary: Origin is always added,
--   so a cache never serves one origin's answer to another.
cors :: AllowedOrigin -> Middleware
cors (AllowedOrigin allowed) app request respond
  | requestMethod request == methodOptions && pathInfo request `elem` [["rpc"], ["query"]] =
      respond (responseLBS status204 (originHeaders <> preflightHeaders) "")
  | otherwise =
      app request (respond . mapResponseHeaders (<> originHeaders))
  where
    allowedBytes = encodeUtf8 allowed
    originHeaders :: [Header]
    originHeaders = case lookup "Origin" (requestHeaders request) of
      Just origin
        | origin == allowedBytes ->
            [ ("Access-Control-Allow-Origin", allowedBytes),
              -- Without this a script cannot read how long to wait after a 429 or 503
              ("Access-Control-Expose-Headers", "Retry-After"),
              ("Vary", "Origin")
            ]
      _ -> [("Vary", "Origin")]
    preflightHeaders :: [Header]
    preflightHeaders = case lookup "Origin" (requestHeaders request) of
      Just origin
        | origin == allowedBytes ->
            [ ("Access-Control-Allow-Methods", "POST"),
              ("Access-Control-Allow-Headers", "Content-Type, Authorization"),
              ("Access-Control-Max-Age", Char8.pack (show preflightMaxAgeSeconds))
            ]
      _ -> []
