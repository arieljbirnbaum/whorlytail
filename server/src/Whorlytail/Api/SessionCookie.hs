{-# LANGUAGE OverloadedStrings #-}

-- The session cookie, for browsers. Other clients keep sending the token in Authorization: Bearer.
--
-- The name carries the __Host- prefix, so a browser only accepts the cookie if it is Secure, has
-- Path=/ and has no Domain: it belongs to the API's own host, and a sibling subdomain cannot set or
-- overwrite it. HttpOnly keeps the token out of scripts, and SameSite=Strict keeps it off requests
-- that other sites start.
module Whorlytail.Api.SessionCookie
  ( cookieName,
    cookieToken,
    newSessionCookie,
    clearedSessionCookie,
  )
where

import Data.ByteString (ByteString)
import Data.ByteString.Builder (toLazyByteString)
import Data.ByteString.Lazy qualified as LazyByteString
import Data.Text.Encoding (decodeUtf8', encodeUtf8)
import Data.Time (NominalDiffTime)
import Data.Time.Clock.POSIX (posixSecondsToUTCTime)
import Web.Cookie (SetCookie (..), defaultSetCookie, parseCookies, renderSetCookie, sameSiteStrict)
import Whorlytail.Accounts.Types (SessionToken (..))

cookieName :: ByteString
cookieName = "__Host-session"

-- The session token in a Cookie header. A header with the cookie twice is refused as a whole, since
-- there is no telling which value the browser meant.
cookieToken :: ByteString -> Maybe SessionToken
cookieToken header = case [value | (name, value) <- parseCookies header, name == cookieName] of
  [value] -> either (const Nothing) (Just . SessionToken) (decodeUtf8' value)
  _ -> Nothing

-- Set-Cookie for a new session. The browser keeps the cookie for the session's absolute lifetime and
-- the server decides, as ever, whether the session is still good.
newSessionCookie :: NominalDiffTime -> SessionToken -> ByteString
newSessionCookie lifetime (SessionToken token) =
  render (sessionCookie {setCookieValue = encodeUtf8 token, setCookieMaxAge = Just (realToFrac lifetime)})

-- Set-Cookie that makes the browser forget the cookie. It must satisfy the same prefix rules.
clearedSessionCookie :: ByteString
clearedSessionCookie =
  render (sessionCookie {setCookieValue = "", setCookieMaxAge = Just 0, setCookieExpires = Just (posixSecondsToUTCTime 0)})

sessionCookie :: SetCookie
sessionCookie =
  defaultSetCookie
    { setCookieName = cookieName,
      setCookiePath = Just "/",
      setCookieDomain = Nothing,
      setCookieSecure = True,
      setCookieHttpOnly = True,
      setCookieSameSite = Just sameSiteStrict
    }

render :: SetCookie -> ByteString
render = LazyByteString.toStrict . toLazyByteString . renderSetCookie
