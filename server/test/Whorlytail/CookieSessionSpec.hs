{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.CookieSessionSpec (tests) where

import Data.Aeson (Value (Null, Object), decode, encode, object, (.=))
import Data.Aeson.KeyMap qualified as KeyMap
import Data.ByteString (ByteString)
import Data.ByteString qualified as ByteString
import Data.ByteString.Char8 qualified as Char8
import Data.ByteString.Lazy qualified as LazyByteString
import Data.List (sort)
import Data.Text (Text)
import Data.Text.Encoding (decodeUtf8, encodeUtf8)
import Network.HTTP.Types (Header, methodPost, statusCode)
import Network.Wai (Application, defaultRequest, requestHeaders, requestMethod)
import Network.Wai.Test (SRequest (..), SResponse (..), runSession, setPath, simpleBody, simpleHeaders, simpleStatus, srequest)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Whorlytail.Api.Errors (ApiError (..), responseBody)
import Whorlytail.Api.Handlers (application)
import Data.List.NonEmpty (NonEmpty ((:|)))
import Whorlytail.Config (AllowedOrigins (..))
import Whorlytail.Json (encodeAccepted)
import Whorlytail.TestAccounts

tests :: TestTree
tests =
  testGroup
    "Cookie sessions"
    [ testCase "a cookie log-in sets a __Host- cookie with the required attributes and keeps the token out of the body" cookieAtLogIn,
      testCase "sign-up can deliver a cookie too" cookieAtSignUp,
      testCase "token delivery is as before: the token in the body, no cookie, no Origin needed" tokenDelivery,
      testCase "an unknown way of delivery is refused" unknownDelivery,
      testCase "a cookie log-in or sign-up needs exactly the site's Origin" originAtLogIn,
      testCase "a cookie session works with the site's Origin" cookieAuthenticates,
      testCase "a cookie session is refused without exactly the site's Origin" cookieNeedsOrigin,
      testCase "the Authorization header wins over the cookie" headerWins,
      testCase "bearer sessions need no Origin" bearerNeedsNoOrigin,
      testCase "logging out with the cookie clears it and ends the session" logOutClears,
      testCase "changePassword gives a new cookie to a cookie session and a new token to a bearer session" changePasswordRotates,
      testCase "a Cookie header that is not exactly one session cookie is not a session" cookieShapes
    ]

siteOrigin :: ByteString
siteOrigin = "https://app.whorlytail.test"

-- Absolute lifetime of the test policy, in seconds
thirtyDays :: ByteString
thirtyDays = "2592000"

withApp :: (Application -> TestServer -> IO a) -> IO a
withApp action = withTestServer $ \testServer ->
  action (application (testEnv testServer (AllowedOrigins (decodeUtf8 siteOrigin :| [])))) testServer

post :: Application -> ByteString -> [Header] -> Value -> IO SResponse
post app path headers body =
  runSession
    ( srequest
        SRequest
          { simpleRequest = setPath defaultRequest {requestMethod = methodPost, requestHeaders = ("Content-Type", "application/json") : headers} path,
            simpleRequestBody = encode body
          }
    )
    app

status :: SResponse -> Int
status = statusCode . simpleStatus

bodyOf :: SResponse -> Maybe Value
bodyOf = decode . simpleBody

fromSite :: Header
fromSite = ("Origin", siteOrigin)

cookieOf :: Text -> Header
cookieOf token = ("Cookie", "__Host-session=" <> encodeUtf8 token)

bearerOf :: Text -> Header
bearerOf token = ("Authorization", "Bearer " <> encodeUtf8 token)

logInBody :: Text -> Text -> Value
logInBody delivery password = object ["account" .= object ["command" .= ("logIn" :: Text), "username" .= ("ada" :: Text), "password" .= password, "deliverSessionAs" .= delivery]]

signUpBody :: Text -> Text -> Value
signUpBody invite delivery =
  object ["account" .= object ["command" .= ("signUp" :: Text), "invite" .= invite, "username" .= ("cara" :: Text), "password" .= ("a long enough password" :: Text), "timeZone" .= ("Europe/Berlin" :: Text), "deliverSessionAs" .= delivery]]

profileQuery :: Value
profileQuery = object ["profile" .= object ["query" .= ("account" :: Text)]]

logOutBody :: Value
logOutBody = object ["logOut" .= object []]

changePasswordBody :: Value
changePasswordBody =
  object ["profile" .= object ["command" .= ("changePassword" :: Text), "currentPassword" .= ("pw" :: Text), "newPassword" .= ("a new long password" :: Text)]]

-- The Set-Cookie headers of a response
setCookies :: SResponse -> [ByteString]
setCookies response = [value | ("Set-Cookie", value) <- simpleHeaders response]

-- The parts of a Set-Cookie value: the name=value, then the attributes
cookieParts :: ByteString -> (ByteString, [ByteString])
cookieParts value = case Char8.splitWith (== ';') value of
  [] -> ("", [])
  first : attributes -> (first, map (Char8.dropWhile (== ' ')) attributes)

-- The token in a Set-Cookie of the session cookie
issuedToken :: SResponse -> IO Text
issuedToken response = case setCookies response of
  [value] | Just token <- ByteString.stripPrefix "__Host-session=" (fst (cookieParts value)) -> pure (decodeUtf8 token)
  other -> assertFailure ("expected one session cookie, got " <> show other)

cookieAtLogIn :: IO ()
cookieAtLogIn = withApp $ \app testServer -> do
  _ <- signUpBearer testServer "ada"
  response <- post app "/rpc" [fromSite] (logInBody "cookie" "pw")
  status response @?= 200
  bodyOf response @?= Just (encodeAccepted ())
  case setCookies response of
    [value] -> do
      let (nameAndToken, attributes) = cookieParts value
      assertBool "the cookie is named __Host-session" ("__Host-session=" `ByteString.isPrefixOf` nameAndToken)
      assertBool "the cookie holds a token" (ByteString.length nameAndToken > ByteString.length "__Host-session=" + 20)
      sort attributes @?= sort ["Path=/", "Max-Age=" <> thirtyDays, "HttpOnly", "Secure", "SameSite=Strict"]
      -- The token is in the cookie and nowhere in what a script can read
      let token = ByteString.drop (ByteString.length "__Host-session=") nameAndToken
      assertBool "the body does not carry the token" (not (token `ByteString.isInfixOf` LazyByteString.toStrict (simpleBody response)))
      -- and it is a session
      profile <- post app "/query" [fromSite, ("Cookie", nameAndToken)] profileQuery
      status profile @?= 200
    other -> assertFailure ("expected one Set-Cookie, got " <> show other)

cookieAtSignUp :: IO ()
cookieAtSignUp = withApp $ \app testServer -> do
  invite <- issueInvite testServer
  response <- post app "/rpc" [fromSite] (signUpBody invite "cookie")
  status response @?= 200
  token <- issuedToken response
  profile <- post app "/query" [fromSite, cookieOf token] profileQuery
  status profile @?= 200

tokenDelivery :: IO ()
tokenDelivery = withApp $ \app testServer -> do
  _ <- signUpBearer testServer "ada"
  -- From a client that sends no Origin at all
  response <- post app "/rpc" [] (logInBody "token" "pw")
  status response @?= 200
  setCookies response @?= []
  case bodyOf response of
    Just (Object fields) -> assertBool "the body has the session token" (KeyMap.member "session" fields)
    other -> assertFailure ("unexpected body " <> show other)

unknownDelivery :: IO ()
unknownDelivery = withApp $ \app testServer -> do
  _ <- signUpBearer testServer "ada"
  mapM_
    ( \delivery -> do
        response <- post app "/rpc" [fromSite] (logInBody delivery "pw")
        status response @?= 400
        setCookies response @?= []
    )
    ["", "Cookie", "both", "bearer"]

-- Origins that are not exactly the site's
wrongOrigins :: [[Header]]
wrongOrigins =
  [] :
  [ [("Origin", other)]
    | other <- ["https://evil.example", "https://app.whorlytail.test.evil.example", "https://sibling.whorlytail.test", "http://app.whorlytail.test", "https://app.whorlytail.test/", "https://app.whorlytail.test:8443", "null", ""]
  ]

originAtLogIn :: IO ()
originAtLogIn = withApp $ \app testServer -> do
  _ <- signUpBearer testServer "ada"
  invite <- issueInvite testServer
  mapM_
    ( \headers -> do
        loggedIn <- post app "/rpc" headers (logInBody "cookie" "pw")
        status loggedIn @?= 403
        bodyOf loggedIn @?= Just (responseBody OriginNotAllowed)
        setCookies loggedIn @?= []
        signedUp <- post app "/rpc" headers (signUpBody invite "cookie")
        status signedUp @?= 403
        setCookies signedUp @?= []
    )
    wrongOrigins
  -- The invite was not spent by the refusals
  allowed <- post app "/rpc" [fromSite] (signUpBody invite "cookie")
  status allowed @?= 200

cookieAuthenticates :: IO ()
cookieAuthenticates = withApp $ \app testServer -> do
  (token, _) <- signUpBearer testServer "ada"
  query <- post app "/query" [fromSite, cookieOf token] profileQuery
  status query @?= 200
  bodyOf query @?= Just (object ["version" .= (0 :: Int), "result" .= object ["username" .= ("ada" :: Text), "timeZone" .= ("Europe/Berlin" :: Text), "email" .= Null]])
  command <- post app "/rpc" [fromSite, cookieOf token] (object ["profile" .= object ["command" .= ("setTimeZone" :: Text), "timeZone" .= ("Asia/Tokyo" :: Text), "idempotencyKey" .= ("cookie-zone" :: Text), "version" .= (0 :: Int)]])
  status command @?= 200

cookieNeedsOrigin :: IO ()
cookieNeedsOrigin = withApp $ \app testServer -> do
  (token, _) <- signUpBearer testServer "ada"
  mapM_
    ( \headers -> do
        query <- post app "/query" (headers <> [cookieOf token]) profileQuery
        status query @?= 403
        bodyOf query @?= Just (responseBody OriginNotAllowed)
        command <- post app "/rpc" (headers <> [cookieOf token]) logOutBody
        status command @?= 403
    )
    wrongOrigins
  -- The refused log-outs did not end the session
  stillGood <- post app "/query" [fromSite, cookieOf token] profileQuery
  status stillGood @?= 200
  -- No session at all is still 401, not 403, whatever the origin
  noSession <- post app "/query" [] profileQuery
  status noSession @?= 401
  bodyOf noSession @?= Just (responseBody MissingOrInvalidSession)

headerWins :: IO ()
headerWins = withApp $ \app testServer -> do
  (adaToken, _) <- signUpBearer testServer "ada"
  (bobToken, _) <- signUpBearer testServer "bob"
  -- Both present: the header's session answers, and the cookie's origin is not even asked about
  both <- post app "/query" [bearerOf adaToken, cookieOf bobToken] profileQuery
  status both @?= 200
  fmap usernameOf (bodyOf both) @?= Just (Just "ada")
  -- A bad header is not rescued by a good cookie
  rescued <- post app "/query" [bearerOf "never-issued", fromSite, cookieOf bobToken] profileQuery
  status rescued @?= 401
  bodyOf rescued @?= Just (responseBody MissingOrInvalidSession)
  malformed <- post app "/query" [("Authorization", "Basic abc"), fromSite, cookieOf bobToken] profileQuery
  status malformed @?= 401
  where
    usernameOf (Object fields) = case KeyMap.lookup "result" fields of
      Just (Object result) -> KeyMap.lookup "username" result
      _ -> Nothing
    usernameOf _ = Nothing

bearerNeedsNoOrigin :: IO ()
bearerNeedsNoOrigin = withApp $ \app testServer -> do
  (token, _) <- signUpBearer testServer "ada"
  mapM_
    ( \headers -> do
        query <- post app "/query" (headers <> [bearerOf token]) profileQuery
        status query @?= 200
    )
    wrongOrigins

logOutClears :: IO ()
logOutClears = withApp $ \app testServer -> do
  (token, _) <- signUpBearer testServer "ada"
  response <- post app "/rpc" [fromSite, cookieOf token] logOutBody
  status response @?= 200
  case setCookies response of
    [value] -> do
      let (nameAndValue, attributes) = cookieParts value
      nameAndValue @?= "__Host-session="
      let withoutExpires = filter (not . ("Expires=" `ByteString.isPrefixOf`)) attributes
      sort withoutExpires @?= sort ["Path=/", "Max-Age=0", "HttpOnly", "Secure", "SameSite=Strict"]
      assertBool "it expires in the past" (any ("Expires=Thu, 01-Jan-1970" `ByteString.isPrefixOf`) attributes)
    other -> assertFailure ("expected one Set-Cookie, got " <> show other)
  after <- post app "/query" [fromSite, cookieOf token] profileQuery
  status after @?= 401
  -- A bearer log-out sets nothing
  (other, _) <- signUpBearer testServer "bob"
  byBearer <- post app "/rpc" [bearerOf other] logOutBody
  status byBearer @?= 200
  setCookies byBearer @?= []

changePasswordRotates :: IO ()
changePasswordRotates = withApp $ \app testServer -> do
  (cookieSession, _) <- signUpBearer testServer "ada"
  byCookie <- post app "/rpc" [fromSite, cookieOf cookieSession] changePasswordBody
  status byCookie @?= 200
  newToken <- issuedToken byCookie
  assertBool "a new session" (newToken /= cookieSession)
  bodyOf byCookie @?= Just (encodeAccepted ())
  old <- post app "/query" [fromSite, cookieOf cookieSession] profileQuery
  status old @?= 401
  fresh <- post app "/query" [fromSite, cookieOf newToken] profileQuery
  status fresh @?= 200
  -- A bearer session gets the token in the body, as before, and no cookie
  (bearerSession, _) <- signUpBearer testServer "bob"
  byBearer <- post app "/rpc" [bearerOf bearerSession] (object ["profile" .= object ["command" .= ("changePassword" :: Text), "currentPassword" .= ("pw" :: Text), "newPassword" .= ("a new long password" :: Text)]])
  status byBearer @?= 200
  setCookies byBearer @?= []
  case bodyOf byBearer of
    Just (Object fields) -> assertBool "the body has the new session token" (KeyMap.member "session" fields)
    other -> assertFailure ("unexpected body " <> show other)

cookieShapes :: IO ()
cookieShapes = withApp $ \app testServer -> do
  (token, _) <- signUpBearer testServer "ada"
  let value = "__Host-session=" <> encodeUtf8 token
      refused cookieHeader = do
        response <- post app "/query" [fromSite, ("Cookie", cookieHeader)] profileQuery
        status response @?= 401
        bodyOf response @?= Just (responseBody MissingOrInvalidSession)
  -- Only the exact name counts, and only once
  mapM_
    refused
    [ "session=" <> encodeUtf8 token,
      "__Secure-session=" <> encodeUtf8 token,
      "x__Host-session=" <> encodeUtf8 token,
      value <> "; " <> value,
      value <> "; __Host-session=other",
      "__Host-session="
    ]
  -- Other cookies beside it do no harm
  ok <- post app "/query" [fromSite, ("Cookie", "theme=dark; " <> value <> "; lang=de")] profileQuery
  status ok @?= 200
