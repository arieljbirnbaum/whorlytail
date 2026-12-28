{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.LoginHardeningSpec (tests) where

import Control.Concurrent.MVar (modifyMVar_, newMVar, readMVar)
import Data.Aeson (Value, decode, encode, object, (.=))
import Data.ByteString (ByteString)
import Data.ByteString.Char8 qualified as Char8
import Data.IORef (readIORef)
import Data.Text (Text)
import Data.Text qualified as Text
import Network.HTTP.Types (Header, methodPost, statusCode)
import Network.Socket (SockAddr (..), tupleToHostAddress)
import Network.Wai (Application, defaultRequest, remoteHost, requestHeaders, requestMethod)
import Network.Wai.Test (SRequest (..), SResponse (..), runSession, setPath, simpleBody, simpleHeaders, simpleStatus, srequest)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, testCase, (@?=))
import Whorlytail.Accounts.Db (lookupCredentials)
import Whorlytail.Accounts.Password (PasswordHashingError (..), currentCost)
import Whorlytail.Accounts.PasswordHasher (PasswordHasher (..))
import Whorlytail.Accounts.Types (PasswordHash (..), Username (..))
import Whorlytail.Api.Errors (ApiError (..), RateLimitScope (..), responseBody)
import Whorlytail.Api.Handlers (Env (..), application)
import Whorlytail.Api.RateLimit (RateLimits (..), newRateLimits, trackedKeys)
import Data.List.NonEmpty (NonEmpty ((:|)))
import Whorlytail.Config (AllowedOrigins (..), RateLimit (..))
import Whorlytail.Config qualified as Config
import Whorlytail.TestAccounts

tests :: TestTree
tests =
  testGroup
    "Log-in hardening"
    [ testCase "an unknown name is checked against a made-up hash, with the same answer as a wrong password" unknownNameIsVerified,
      testCase "the made-up hash costs what a new password costs" dummyHasCurrentCost,
      testCase "when hashing is saturated the answer is 503 with Retry-After" hashingSaturated,
      testCase "log-ins are limited per client and per name, client first" logInLimits,
      testCase "a successful log-in refunds the client and clears the username" successfulLoginSettlesLimits,
      testCase "the CF-Connecting-IP header is believed from the tunnel only" headerTrust,
      testCase "names that cannot exist are not remembered" invalidNamesAreNotTracked,
      testCase "sign-up is limited per client" signUpLimits,
      testCase "changePassword is limited per client and per account" changePasswordLimits,
      testCase "a 429 can be read by the site" limitHeadersAreExposed,
      testCase "refusals are logged as counts, with no address or name" refusalsAreLoggedAsCounts
    ]

-- Three log-in tries per client per hour, two per name; two sign-ups; two password changes
tightLimits :: Config.RateLimitConfig
tightLimits =
  Config.RateLimitConfig
    { Config.logInPerClient = perHour 3,
      Config.logInPerUsername = perHour 2,
      Config.signUpPerClient = perHour 2,
      Config.changePasswordPerClient = perHour 2,
      Config.changePasswordPerAccount = perHour 2,
      Config.requestPasswordResetPerClient = perHour 2,
      Config.requestPasswordResetPerUsername = perHour 2,
      Config.completePasswordResetPerClient = perHour 2,
      Config.verifyEmailPerClient = perHour 2,
      Config.requestEmailChangePerClient = perHour 2,
      Config.requestEmailChangePerAccount = perHour 2,
      Config.maxTrackedKeys = 1000
    }
  where
    perHour n = RateLimit {allowedAttempts = n, window = 3600}

origin :: AllowedOrigins
origin = AllowedOrigins ("https://app.whorlytail.test" :| [])

-- The server with the given limits, over the test server's database and clock
limitedApp :: TestServer -> Config.RateLimitConfig -> IO (Application, RateLimits)
limitedApp testServer config = do
  limits <- newRateLimits config
  pure (application (testEnv testServer origin) {rateLimits = limits}, limits)

-- The two kinds of peer: cloudflared on this machine, and anything else
loopback, elsewhere :: SockAddr
loopback = SockAddrInet 4000 (tupleToHostAddress (127, 0, 0, 1))
elsewhere = SockAddrInet 4000 (tupleToHostAddress (198, 51, 100, 9))

-- What cloudflared adds to a request it forwards for this client
forClient :: ByteString -> [Header]
forClient address = [("CF-Connecting-IP", address)]

post :: Application -> SockAddr -> [Header] -> Value -> IO SResponse
post app peer headers body =
  runSession
    ( srequest
        SRequest
          { simpleRequest = setPath defaultRequest {requestMethod = methodPost, requestHeaders = ("Content-Type", "application/json") : headers, remoteHost = peer} "/rpc",
            simpleRequestBody = encode body
          }
    )
    app

statusOf :: SResponse -> Int
statusOf = statusCode . simpleStatus

bodyOf :: SResponse -> Maybe Value
bodyOf = decode . simpleBody

logInBody :: Text -> Text -> Value
logInBody name password = object ["account" .= object ["command" .= ("logIn" :: Text), "username" .= name, "password" .= password, "deliverSessionAs" .= ("token" :: Text)]]

-- A log-in from a client behind the tunnel
logIn :: Application -> ByteString -> Text -> Text -> IO SResponse
logIn app client name password = post app loopback (forClient client) (logInBody name password)

numbered :: Text -> Int -> Text
numbered prefix n = prefix <> Text.pack (show n)

-- A hasher that remembers every hash a password was checked against
recording :: PasswordHasher -> IO (PasswordHasher, IO [PasswordHash])
recording hasher = do
  seen <- newMVar []
  let verifyAndNote password stored = modifyMVar_ seen (pure . (stored :)) >> verify hasher password stored
  pure (hasher {verify = verifyAndNote}, reverse <$> readMVar seen)

unknownNameIsVerified :: IO ()
unknownNameIsVerified = withTestServer $ \testServer -> do
  _ <- signUp testServer "ada"
  (noting, checked) <- recording (testHasher testServer)
  let app = application ((testEnv testServer origin) {passwordHasher = noting})
      dummy = unknownAccountHash (testHasher testServer)
  stored <- lookupCredentials (testAccounts testServer) (Username "ada") >>= maybe (fail "no account") (pure . snd)
  wrong <- logIn app "203.0.113.1" "ada" "not the password"
  statusOf wrong @?= 401
  checked >>= \seen -> assertBool "only the stored hash was checked" (seen == [stored])
  -- Unknown names, including ones that cannot be names, run the same check against the made-up hash
  mapM_
    ( \name -> do
        unknown <- logIn app "203.0.113.1" name "not the password"
        statusOf unknown @?= 401
        bodyOf unknown @?= bodyOf wrong
    )
    ["nobody", "Not A Name!", ""]
  checked >>= \seen -> assertBool "each unknown name was checked against the made-up hash" (seen == stored : replicate 3 dummy)
  assertBool "the made-up hash is not any account's" (stored /= dummy)
  right <- logIn app "203.0.113.1" "ada" "pw"
  statusOf right @?= 200

dummyHasCurrentCost :: IO ()
dummyHasCurrentCost = withTestServer $ \testServer ->
  cost (unknownAccountHash (testHasher testServer)) @?= currentCost

hashingSaturated :: IO ()
hashingSaturated = withTestServer $ \testServer -> do
  _ <- signUp testServer "ada"
  let busy = (testHasher testServer) {verify = \_ _ -> pure (Left HashingBusy)}
      app = application ((testEnv testServer origin) {passwordHasher = busy})
  response <- logIn app "203.0.113.1" "ada" "pw"
  statusOf response @?= 503
  bodyOf response @?= Just (responseBody ServerBusy)
  lookup "Retry-After" (simpleHeaders response) @?= Just "1"

logInLimits :: IO ()
logInLimits = withTestServer $ \testServer -> do
  (app, limits) <- limitedApp testServer tightLimits
  let a = "203.0.113.1"
      b = "203.0.113.2"
      tries client = mapM (\name -> logIn app client name "wrong")
  -- A name allows two tries; the third is 429 and says when the next token is back (3600 s / 2)
  first <- tries a ["ada", "ada", "ada"]
  map statusOf first @?= [401, 401, 429]
  bodyOf (last first) @?= Just (responseBody (RateLimited RateLimitUsername 1800))
  lookup "Retry-After" (simpleHeaders (last first)) @?= Just "1800"
  -- That was the client's third try (3600 s / 3 per token), so any name now waits for the client
  limited <- logIn app a "bob" "wrong"
  (statusOf limited, bodyOf limited) @?= (429, Just (responseBody (RateLimited RateLimitClient 1200)))
  -- Another client is not limited by that, but the name still is
  other <- logIn app b "ada" "wrong"
  (statusOf other, bodyOf other) @?= (429, Just (responseBody (RateLimited RateLimitUsername 1800)))
  -- A client with no tries left spends nothing of a name's, so b still has both tries at carol
  _ <- tries a (replicate 5 "carol")
  carol <- tries b ["carol", "carol", "carol"]
  map statusOf carol @?= [401, 401, 429]
  -- Time gives tries back
  advanceClock testServer 1800
  later <- logIn app b "ada" "wrong"
  statusOf later @?= 401
  trackedKeys (logInPerUsername limits) >>= (@?= 2)

successfulLoginSettlesLimits :: IO ()
successfulLoginSettlesLimits = withTestServer $ \testServer -> do
  _ <- signUp testServer "ada"
  (app, limits) <- limitedApp testServer tightLimits
  let a = "203.0.113.1"
      b = "203.0.113.2"
  -- One failure, then a correct log-in: the name's bucket is cleared and the client's token is refunded
  wrong <- logIn app a "ada" "wrong"
  statusOf wrong @?= 401
  right <- logIn app a "ada" "pw"
  statusOf right @?= 200
  trackedKeys (logInPerUsername limits) >>= (@?= 0)
  -- Failures against ada are allowed again immediately (a full username burst). Without the
  -- client refund those two would have hit the client limit (1 kept success spend + 2 = 3).
  again <- mapM (const (logIn app a "ada" "wrong")) [1 .. 2 :: Int]
  map statusOf again @?= [401, 401]
  -- The success refunded one token, not the whole bucket: after 1 - 1 + 2 spends the client is full
  limited <- logIn app a "carol" "wrong"
  (statusOf limited, bodyOf limited) @?= (429, Just (responseBody (RateLimited RateLimitClient 1200)))
  -- Succeeding as ada must not clear failures recorded against another username
  advanceClock testServer 3600
  mapM_ (const (logIn app b "bob" "wrong")) [1 .. 2 :: Int]
  adaOk <- logIn app b "ada" "pw"
  statusOf adaOk @?= 200
  still <- logIn app b "bob" "wrong"
  (statusOf still, bodyOf still) @?= (429, Just (responseBody (RateLimited RateLimitUsername 1800)))

headerTrust :: IO ()
headerTrust = withTestServer $ \testServer -> do
  (app, _) <- limitedApp testServer tightLimits
  let tryFrom peer claim name = post app peer claim (logInBody name "wrong")
  -- From the tunnel the header names the client, so different values are different clients
  tunnelled <- mapM (\n -> tryFrom loopback (forClient (Char8.pack ("203.0.113." <> show n))) (numbered "t" n)) [1 .. 6]
  map statusOf tunnelled @?= replicate 6 401
  -- From elsewhere the header is ignored, so changing it buys nothing: the connection is the client
  forged <- mapM (\n -> tryFrom elsewhere (forClient (Char8.pack ("203.0.113." <> show n))) (numbered "f" n)) [1 .. 5]
  map statusOf forged @?= [401, 401, 401, 429, 429]
  -- On the loopback interface without a believable header, everyone is one client
  anonymous <- mapM (\n -> tryFrom loopback (forClient "not an address") (numbered "a" n)) [1 .. 4]
  map statusOf anonymous @?= [401, 401, 401, 429]

invalidNamesAreNotTracked :: IO ()
invalidNamesAreNotTracked = withTestServer $ \testServer -> do
  (app, limits) <- limitedApp testServer tightLimits
  responses <- mapM (\name -> logIn app "203.0.113.1" name "wrong") [" Not A Name!", Text.replicate 100000 "x"]
  map statusOf responses @?= [401, 401]
  trackedKeys (logInPerUsername limits) >>= (@?= 0)
  trackedKeys (logInPerClient limits) >>= (@?= 1)

signUpLimits :: IO ()
signUpLimits = withTestServer $ \testServer -> do
  (app, _) <- limitedApp testServer tightLimits
  let signUpAs client =
        post app loopback (forClient client) $
          object ["account" .= object ["command" .= ("signUp" :: Text), "invite" .= ("nope" :: Text), "username" .= ("cara" :: Text), "password" .= ("a long enough password" :: Text), "timeZone" .= ("Europe/Berlin" :: Text), "deliverSessionAs" .= ("token" :: Text)]]
  first <- mapM (const (signUpAs "203.0.113.1")) [1 .. 3 :: Int]
  map statusOf first @?= [422, 422, 429]
  bodyOf (last first) @?= Just (responseBody (RateLimited RateLimitClient 1800))
  other <- signUpAs "203.0.113.2"
  statusOf other @?= 422

changePasswordLimits :: IO ()
changePasswordLimits = withTestServer $ \testServer -> do
  (token, _) <- signUpBearer testServer "ada"
  (app, _) <- limitedApp testServer tightLimits
  let change client =
        post app loopback (forClient client <> [("Authorization", "Bearer " <> Char8.pack (Text.unpack token))]) $
          object ["profile" .= object ["command" .= ("changePassword" :: Text), "currentPassword" .= ("wrong" :: Text), "newPassword" .= ("a long enough password" :: Text)]]
  first <- mapM (const (change "203.0.113.1")) [1 .. 3 :: Int]
  map statusOf first @?= [422, 422, 429]
  -- The client's own limit fires first on that third try
  bodyOf (last first) @?= Just (responseBody (RateLimited RateLimitClient 1800))
  -- The account has had its two tries, whoever made them
  other <- change "203.0.113.2"
  (statusOf other, bodyOf other) @?= (429, Just (responseBody (RateLimited RateLimitAccount 1800)))
  advanceClock testServer 1800
  later <- change "203.0.113.2"
  statusOf later @?= 422

limitHeadersAreExposed :: IO ()
limitHeadersAreExposed = withTestServer $ \testServer -> do
  (app, _) <- limitedApp testServer tightLimits
  let AllowedOrigins (allowed :| _) = origin
      fromSite = ("Origin", Char8.pack (Text.unpack allowed)) : forClient "203.0.113.1"
  responses <- mapM (const (post app loopback fromSite (logInBody "ada" "wrong"))) [1 .. 3 :: Int]
  map statusOf responses @?= [401, 401, 429]
  let limited = last responses
  lookup "Access-Control-Expose-Headers" (simpleHeaders limited) @?= Just "Retry-After"
  lookup "Access-Control-Allow-Origin" (simpleHeaders limited) @?= Just (Char8.pack (Text.unpack allowed))

refusalsAreLoggedAsCounts :: IO ()
refusalsAreLoggedAsCounts = withTestServer $ \testServer -> do
  (app, _) <- limitedApp testServer tightLimits
  let tryAda = logIn app "203.0.113.1" "ada" "wrong"
  -- Refused by the name's limit, then by the client's
  responses <- mapM (const tryAda) [1 .. 4 :: Int]
  map statusOf responses @?= [401, 401, 429, 429]
  readIORef (testRefusalLines testServer) >>= (@?= [])
  advanceClock testServer refusalReportInterval
  _ <- tryAda
  readIORef (testRefusalLines testServer)
    >>= (@?= ["whorlytail-server: requests refused since 2026-12-02T00:00:00Z: logIn.perClient=2 logIn.perUsername=1 cfConnectingIp.believed=5"])
