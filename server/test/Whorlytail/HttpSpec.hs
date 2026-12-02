{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.HttpSpec (tests) where

import Data.Aeson (Value (..), decode, encode, object, toJSON, withObject, (.:), (.=))
import Data.Aeson.Types (Parser, parseMaybe)
import Data.Aeson.Key (Key)
import Data.Aeson.KeyMap qualified as KeyMap
import Data.ByteString (ByteString)
import Data.ByteString.Lazy qualified as LazyByteString
import Data.Text (Text)
import Data.Text qualified as Text
import Data.Text.Encoding (decodeUtf8Lenient, encodeUtf8)
import Data.Time (NominalDiffTime)
import Data.UUID.Types qualified as UUID
import Database.SQLite.Simple (Only (..), execute)
import Network.HTTP.Types (Header, Method, methodGet, methodPost, statusCode)
import Network.Wai (Application, defaultRequest, requestHeaders, requestMethod)
import Network.Wai.Test (SRequest (..), SResponse (..), runSession, setPath, simpleBody, simpleStatus, srequest)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Whorlytail.Accounts.Types
  ( ClearPlanTimeZoneRejection (..),
    ChangePasswordRejection (..),
    PasswordRejection (..),
    SetAccountTimeZoneRejection (..),
    SetPlanTimeZoneRejection (..),
    SignUpRejection (..),
    Username (..),
  )
import Whorlytail.Api.Errors (ApiError (..), maxRequestBodyBytes, responseBody)
import Whorlytail.Api.Handlers (application)
import Whorlytail.Api.Uri (UriContext (..), renderGoalUri, renderPlanUri)
import Whorlytail.Backlog (Uid (..))
import Whorlytail.Config (AllowedOrigin (..), ServerName (..))
import Whorlytail.Tenant.Db (planConnection)
import Whorlytail.TestAccounts

tests :: TestTree
tests =
  testGroup
    "HTTP status classes"
    [ testCase "POST /query without a token is 401, even with an empty or garbage body" queryAuthBeforeBody,
      testCase "a missing or wrong Content-Type is 415 JSON after a session is accepted" contentTypeIsTyped,
      testCase "a missing Content-Type on a session-less account command is 415 JSON" accountContentTypeIsTyped,
      testCase "non-JSON bodies and unknown paths and methods are typed JSON" protocolErrorsAreTyped,
      testCase "accepted work is 200, domain refusals and conflicts use the mapped 4xx" domainStatuses,
      testCase "a corrupt log is 500 JSON with no internal detail" internalErrorsAreOpaque,
      testCase "signUp requires a zone from the bundled tz database" signUpRequiresZone,
      testCase "the account's zone is read and changed through the profile" profileZone,
      testCase "a plan's zone overrides the account's, and clearing it falls back" planZoneOverridesAccountZone,
      testCase "every response says no-store" responsesAreNotCached,
      testCase "an expired session is 401 sessionExpired, distinct from an unknown token" expiredSessionIsTyped,
      testCase "use over HTTP slides the expiry, and idleness ends it" useSlidesExpiryOverHttp,
      testCase "changing the password ends the other sessions and rotates the caller's" changePasswordEndsSessions,
      testCase "passwords have 8 to 255 characters, counted as code points" passwordPolicy,
      testCase "the finishedWithUnfinishedChild query follows finishing and reopening" softWarningIsQueryable
    ]

queryAuthBeforeBody :: IO ()
queryAuthBeforeBody = withApp $ \app -> do
  expectJson app methodPost "/query" [] "{}" 401 (== responseBody MissingOrInvalidSession)
  expectJson app methodPost "/query" [] "garbage" 401 (== responseBody MissingOrInvalidSession)
  expectJson app methodPost "/query" jsonHeaders "{}" 401 (== responseBody MissingOrInvalidSession)
  expectJson app methodPost "/query" jsonHeaders "garbage" 401 (== responseBody MissingOrInvalidSession)
  expectJson app methodPost "/rpc" jsonHeaders "{}" 401 (== responseBody MissingOrInvalidSession)
  expectJson app methodPost "/rpc" jsonHeaders "garbage" 401 (== responseBody MissingOrInvalidSession)
  expectJson app methodPost "/rpc" jsonHeaders (encode (object ["plans" .= object []])) 401 (== responseBody MissingOrInvalidSession)

contentTypeIsTyped :: IO ()
contentTypeIsTyped = withAppAndServer $ \app testServer -> do
  (token, _) <- signUpBearer testServer "ada"
  let auth = bearerHeader token
  expectJson app methodPost "/query" auth "{}" 415 (== responseBody (UnsupportedMediaType Nothing))
  expectJson app methodPost "/query" (("Content-Type", "text/plain") : auth) "{}" 415 (== responseBody (UnsupportedMediaType (Just "text/plain")))
  expectJson app methodPost "/query" (("Content-Type", "application/json; charset=utf-8") : auth) "{}" 400 (errorField "malformedRequest")

accountContentTypeIsTyped :: IO ()
accountContentTypeIsTyped = withApp $ \app -> do
  let signUpBody = "{\"account\":{\"command\":\"signUp\",\"invite\":\"x\",\"username\":\"ada\",\"password\":\"pw\",\"deliverSessionAs\":\"token\"}}"
  expectJson app methodPost "/rpc" [] (lazy signUpBody) 415 (== responseBody (UnsupportedMediaType Nothing))
  expectJson app methodPost "/rpc" [("Content-Type", "text/plain")] (lazy signUpBody) 415 (== responseBody (UnsupportedMediaType (Just "text/plain")))

protocolErrorsAreTyped :: IO ()
protocolErrorsAreTyped = withAppAndServer $ \app testServer -> do
  (token, _) <- signUpBearer testServer "ada"
  let auth = jsonHeaders <> bearerHeader token
  expectJson app methodPost "/query" auth "garbage" 400 (errorField "malformedRequest")
  expectJson app methodPost "/rpc" auth "garbage" 400 (errorField "malformedRequest")
  expectJson app methodPost "/nope" auth "{}" 404 (errorField "notFound")
  expectJson app methodGet "/query" auth "{}" 405 (errorField "methodNotAllowed")
  tooLarge <- expect app methodPost "/query" auth (LazyByteString.replicate (fromIntegral maxRequestBodyBytes + 1) 120)
  statusCode (simpleStatus tooLarge) @?= 413
  jsonEq (responseBody PayloadTooLarge) tooLarge

domainStatuses :: IO ()
domainStatuses = withAppAndServer $ \app testServer -> do
  (adaToken, ada) <- signUpBearer testServer "ada"
  (bobToken, _) <- signUpBearer testServer "bob"
  plan <- newPlan testServer ada 1
  let adaAuth = jsonHeaders <> bearerHeader adaToken
      bobAuth = jsonHeaders <> bearerHeader bobToken
      adaContext = UriContext (Username "ada") (ServerName "whorlytail.test")
      bobContext = UriContext (Username "bob") (ServerName "whorlytail.test")
      planUri = renderPlanUri adaContext plan
      bobPlanUri = renderPlanUri bobContext plan
      goalA = renderGoalUri adaContext plan (Uid (UUID.fromWords64 0 1))
      goalB = renderGoalUri adaContext plan (Uid (UUID.fromWords64 0 2))
  expectJson app methodPost "/query" adaAuth (encode (object ["plans" .= object ["query" .= ("listPlans" :: Text)]])) 200 isArray
  _ <- expectJson app methodPost "/rpc" adaAuth (setGoal planUri goalA "a") 200 (has "accepted")
  _ <- expectJson app methodPost "/rpc" adaAuth (setGoal planUri goalB "b") 200 (has "accepted")
  _ <- expectJson app methodPost "/rpc" adaAuth (addEdge planUri goalA goalB) 200 (has "accepted")
  expectJson app methodPost "/rpc" adaAuth (addEdge planUri goalB goalA) 422 (has "rejected")
  expectJson app methodPost "/query" bobAuth (encode (object ["backlog" .= object ["plan" .= bobPlanUri, "query" .= ("goals" :: Text)]])) 404 (errorField "planNotFound")
  expectJson app methodPost "/rpc" bobAuth (encode (object ["plans" .= object ["command" .= ("createPlan" :: Text), "plan" .= bobPlanUri, "name" .= ("mine" :: Text)]])) 409 (has "rejected")
  expectJson app methodPost "/rpc" bobAuth (encode (object ["plans" .= object ["command" .= ("renamePlan" :: Text), "plan" .= bobPlanUri, "name" .= ("mine" :: Text)]])) 404 (has "rejected")
  invite <- issueInvite testServer
  expectJson app methodPost "/rpc" jsonHeaders (encode (object ["account" .= object ["command" .= ("signUp" :: Text), "invite" .= invite, "username" .= ("Ada" :: Text), "password" .= ("a long enough password" :: Text), "timeZone" .= ("Europe/Berlin" :: Text), "deliverSessionAs" .= ("token" :: Text)]])) 400 (has "rejected")
  expectJson app methodPost "/rpc" jsonHeaders (encode (object ["account" .= object ["command" .= ("signUp" :: Text), "invite" .= ("nope" :: Text), "username" .= ("cara" :: Text), "password" .= ("a long enough password" :: Text), "timeZone" .= ("Europe/Berlin" :: Text), "deliverSessionAs" .= ("token" :: Text)]])) 422 (has "rejected")
  expectJson app methodPost "/rpc" jsonHeaders (encode (object ["account" .= object ["command" .= ("signUp" :: Text), "invite" .= invite, "username" .= ("ada" :: Text), "password" .= ("a long enough password" :: Text), "timeZone" .= ("Europe/Berlin" :: Text), "deliverSessionAs" .= ("token" :: Text)]])) 409 (has "rejected")
  expectJson app methodPost "/rpc" jsonHeaders (encode (object ["account" .= object ["command" .= ("logIn" :: Text), "username" .= ("ada" :: Text), "password" .= ("wrong" :: Text), "deliverSessionAs" .= ("token" :: Text)]])) 401 (has "rejected")
  expectJson app methodPost "/rpc" jsonHeaders (encode (object ["account" .= object ["command" .= ("logIn" :: Text), "username" .= ("ada" :: Text), "password" .= ("pw" :: Text), "deliverSessionAs" .= ("token" :: Text)]])) 200 (has "session")

signUpRequiresZone :: IO ()
signUpRequiresZone = withAppAndServer $ \app testServer -> do
  invite <- issueInvite testServer
  let signUpWith fields = encode (object ["account" .= object (["command" .= ("signUp" :: Text), "invite" .= invite, "username" .= ("ada" :: Text), "password" .= ("a long enough password" :: Text), "deliverSessionAs" .= ("token" :: Text)] <> fields)])
      refusedAs err code body = do
        response <- expect app methodPost "/rpc" jsonHeaders body
        statusCode (simpleStatus response) @?= code
        jsonEq (responseBody err) response
  refusedAs (SignUpRefused TimeZoneInvalid) 400 (signUpWith ["timeZone" .= ("Mars/Base" :: Text)])
  refusedAs (SignUpRefused TimeZoneInvalid) 400 (signUpWith ["timeZone" .= ("europe/berlin" :: Text)])
  refusedAs (SignUpRefused TimeZoneInvalid) 400 (signUpWith ["timeZone" .= ("+01:00" :: Text)])
  expectJson app methodPost "/rpc" jsonHeaders (signUpWith []) 400 (errorField "malformedRequest")
  expectJson app methodPost "/rpc" jsonHeaders (signUpWith ["timeZone" .= Null]) 400 (errorField "malformedRequest")
  -- Refusals leave the invite unspent
  expectJson app methodPost "/rpc" jsonHeaders (signUpWith ["timeZone" .= ("Asia/Tokyo" :: Text)]) 200 (has "session")

profileZone :: IO ()
profileZone = withAppAndServer $ \app testServer -> do
  tokyo <- zoneNamed "Asia/Tokyo"
  (adaToken, _) <- signUpIn testServer "ada" tokyo
  (bobToken, _) <- signUpBearer testServer "bob"
  let adaAuth = jsonHeaders <> bearerHeader adaToken
      bobAuth = jsonHeaders <> bearerHeader bobToken
      profile auth = expectJson app methodPost "/query" auth (encode (object ["profile" .= object ["query" .= ("account" :: Text)]])) 200
      setTimeZone auth zone = expect app methodPost "/rpc" auth (encode (object ["profile" .= object ["command" .= ("setTimeZone" :: Text), "timeZone" .= (zone :: Text)]]))
  profile adaAuth (== object ["username" .= ("ada" :: Text), "timeZone" .= ("Asia/Tokyo" :: Text)])
  accepted <- setTimeZone adaAuth "America/New_York"
  statusCode (simpleStatus accepted) @?= 200
  profile adaAuth (== object ["username" .= ("ada" :: Text), "timeZone" .= ("America/New_York" :: Text)])
  refused <- setTimeZone adaAuth "Mars/Base"
  statusCode (simpleStatus refused) @?= 400
  jsonEq (responseBody (SetAccountTimeZoneRefused AccountTimeZoneInvalid)) refused
  profile adaAuth (== object ["username" .= ("ada" :: Text), "timeZone" .= ("America/New_York" :: Text)])
  profile bobAuth (== object ["username" .= ("bob" :: Text), "timeZone" .= ("Europe/Berlin" :: Text)])

planZoneOverridesAccountZone :: IO ()
planZoneOverridesAccountZone = withAppAndServer $ \app testServer -> do
  tokyo <- zoneNamed "Asia/Tokyo"
  (adaToken, ada) <- signUpIn testServer "ada" tokyo
  (bobToken, _) <- signUpBearer testServer "bob"
  plan <- newPlan testServer ada 1
  other <- newPlan testServer ada 2
  let adaAuth = jsonHeaders <> bearerHeader adaToken
      bobAuth = jsonHeaders <> bearerHeader bobToken
      adaContext = UriContext (Username "ada") (ServerName "whorlytail.test")
      bobContext = UriContext (Username "bob") (ServerName "whorlytail.test")
      planCommand context target command fields = encode (object ["plans" .= object (["command" .= (command :: Text), "plan" .= renderPlanUri context target] <> fields)])
      setPlanZone auth context target zone = expect app methodPost "/rpc" auth (planCommand context target "setPlanTimeZone" ["timeZone" .= (zone :: Text)])
      clearPlanZone auth context target = expect app methodPost "/rpc" auth (planCommand context target "clearPlanTimeZone" [])
      setAccountZone zone = expectJson app methodPost "/rpc" adaAuth (encode (object ["profile" .= object ["command" .= ("setTimeZone" :: Text), "timeZone" .= (zone :: Text)]])) 200 (has "accepted")
      listed = do
        response <- expect app methodPost "/query" adaAuth (encode (object ["plans" .= object ["query" .= ("listPlans" :: Text)]]))
        statusCode (simpleStatus response) @?= 200
        case decode (simpleBody response) >>= traverse (parseMaybe zonesOf) of
          Just zones -> pure zones
          Nothing -> assertFailure ("unexpected listing " <> show (simpleBody response))
      zonesOf :: Value -> Parser (Maybe Text, Text)
      zonesOf = withObject "plan" $ \fields -> (,) <$> fields .: "timeZone" <*> fields .: "effectiveTimeZone"
  listed >>= (@?= [(Nothing, "Asia/Tokyo"), (Nothing, "Asia/Tokyo")])
  set <- setPlanZone adaAuth adaContext plan "America/New_York"
  statusCode (simpleStatus set) @?= 200
  listed >>= (@?= [(Just "America/New_York", "America/New_York"), (Nothing, "Asia/Tokyo")])
  setAccountZone "Europe/Berlin"
  listed >>= (@?= [(Just "America/New_York", "America/New_York"), (Nothing, "Europe/Berlin")])
  cleared <- clearPlanZone adaAuth adaContext plan
  statusCode (simpleStatus cleared) @?= 200
  listed >>= (@?= [(Nothing, "Europe/Berlin"), (Nothing, "Europe/Berlin")])
  invalid <- setPlanZone adaAuth adaContext plan "Mars/Base"
  statusCode (simpleStatus invalid) @?= 400
  jsonEq (responseBody (SetPlanTimeZoneRefused PlanTimeZoneInvalid)) invalid
  foreignSet <- setPlanZone bobAuth bobContext other "Asia/Tokyo"
  statusCode (simpleStatus foreignSet) @?= 404
  jsonEq (responseBody (SetPlanTimeZoneRefused PlanTimeZoneUnknownPlan)) foreignSet
  foreignClear <- clearPlanZone bobAuth bobContext other
  statusCode (simpleStatus foreignClear) @?= 404
  jsonEq (responseBody (ClearPlanTimeZoneRefused ClearPlanTimeZoneUnknownPlan)) foreignClear
  listed >>= (@?= [(Nothing, "Europe/Berlin"), (Nothing, "Europe/Berlin")])

softWarningIsQueryable :: IO ()
softWarningIsQueryable = withAppAndServer $ \app testServer -> do
  (token, session) <- signUpBearer testServer "ada"
  plan <- newPlan testServer session 1
  let auth = jsonHeaders <> bearerHeader token
      context = UriContext (Username "ada") (ServerName "whorlytail.test")
      planUri = renderPlanUri context plan
      parent = renderGoalUri context plan (Uid (UUID.fromWords64 0 1))
      child = renderGoalUri context plan (Uid (UUID.fromWords64 0 2))
      command body = expectJson app methodPost "/rpc" auth body 200 (has "accepted")
      warned expected = expectJson app methodPost "/query" auth (backlogQuery planUri "finishedWithUnfinishedChild") 200 (== toJSON (expected :: [Text]))
  command (setGoal planUri parent "parent")
  command (setGoal planUri child "child")
  command (setParent planUri child parent)
  warned []
  command (setState planUri parent "completed")
  warned [parent]
  command (setState planUri child "cancelled")
  warned []
  command (setState planUri child "needsAction")
  warned [parent]

internalErrorsAreOpaque :: IO ()
internalErrorsAreOpaque = withAppAndServer $ \app testServer -> do
  (token, session) <- signUpBearer testServer "ada"
  plan <- newPlan testServer session 1
  openPlan testServer session plan $ \planDb ->
    execute
      (planConnection planDb)
      "INSERT INTO command_log (recorded_at, command) VALUES ('1970-01-01T00:00:00.000Z', ?)"
      (Only ("{\"command\":\"explode\"}" :: String))
  let context = UriContext (Username "ada") (ServerName "whorlytail.test")
      body = encode (object ["backlog" .= object ["plan" .= renderPlanUri context plan, "query" .= ("goals" :: Text)]])
  response <- expect app methodPost "/query" (jsonHeaders <> bearerHeader token) body
  statusCode (simpleStatus response) @?= 500
  jsonEq (responseBody Internal) response
  assertBool "500 must not include the log detail" $
    not ("explode" `Text.isInfixOf` decodeUtf8Lenient (LazyByteString.toStrict (simpleBody response)))

responsesAreNotCached :: IO ()
responsesAreNotCached = withAppAndServer $ \app testServer -> do
  (token, _) <- signUpBearer testServer "ada"
  let profile = encode (object ["profile" .= object ["query" .= ("account" :: Text)]])
      logIn = encode (object ["account" .= object ["command" .= ("logIn" :: Text), "username" .= ("ada" :: Text), "password" .= ("pw" :: Text), "deliverSessionAs" .= ("token" :: Text)]])
  responses <-
    sequence
      [ expect app methodPost "/rpc" jsonHeaders logIn,
        expect app methodPost "/query" (jsonHeaders <> bearerHeader token) profile,
        expect app methodPost "/query" jsonHeaders profile,
        expect app methodGet "/nowhere" [] ""
      ]
  map (lookup "Cache-Control" . simpleHeaders) responses @?= replicate 4 (Just "no-store")
  map (statusCode . simpleStatus) responses @?= [200, 200, 401, 404]

expiredSessionIsTyped :: IO ()
expiredSessionIsTyped = withAppAndServer $ \app testServer -> do
  (token, _) <- signUpBearer testServer "ada"
  let auth = jsonHeaders <> bearerHeader token
      profile = encode (object ["profile" .= object ["query" .= ("account" :: Text)]])
      logOut = encode (object ["logOut" .= object []])
  expectJson app methodPost "/query" auth profile 200 (has "username")
  advanceClock testServer (8 * day)
  expectJson app methodPost "/query" auth profile 401 (== responseBody SessionExpired)
  expectJson app methodPost "/rpc" auth logOut 401 (== responseBody SessionExpired)
  expectJson app methodPost "/query" (jsonHeaders <> bearerHeader "never-issued") profile 401 (== responseBody MissingOrInvalidSession)
  assertBool "the two 401s must differ" (responseBody SessionExpired /= responseBody MissingOrInvalidSession)

useSlidesExpiryOverHttp :: IO ()
useSlidesExpiryOverHttp = withAppAndServer $ \app testServer -> do
  (token, _) <- signUpBearer testServer "ada"
  let auth = jsonHeaders <> bearerHeader token
      profile = encode (object ["profile" .= object ["query" .= ("account" :: Text)]])
  mapM_
    (\_ -> advanceClock testServer (5 * day) >> expectJson app methodPost "/query" auth profile 200 (has "username"))
    [1 .. 4 :: Int]
  advanceClock testServer (8 * day)
  expectJson app methodPost "/query" auth profile 401 (== responseBody SessionExpired)

changePasswordEndsSessions :: IO ()
changePasswordEndsSessions = withAppAndServer $ \app testServer -> do
  (firstToken, _) <- signUpBearer testServer "ada"
  (otherToken, _) <- signUpBearer testServer "bob"
  let logIn password = expect app methodPost "/rpc" jsonHeaders (encode (object ["account" .= object ["command" .= ("logIn" :: Text), "username" .= ("ada" :: Text), "password" .= (password :: Text), "deliverSessionAs" .= ("token" :: Text)]]))
      changePassword token current new =
        expect app methodPost "/rpc" (jsonHeaders <> bearerHeader token) (encode (object ["profile" .= object ["command" .= ("changePassword" :: Text), "currentPassword" .= (current :: Text), "newPassword" .= (new :: Text)]]))
      profile token = expect app methodPost "/query" (jsonHeaders <> bearerHeader token) (encode (object ["profile" .= object ["query" .= ("account" :: Text)]]))
      statusOf = fmap (statusCode . simpleStatus)
  secondToken <- logIn "pw" >>= sessionIn
  -- A wrong current password changes nothing
  refused <- changePassword firstToken "not the password" "new password"
  statusCode (simpleStatus refused) @?= 422
  jsonEq (responseBody (ChangePasswordRefused CurrentPasswordWrong)) refused
  statusOf (profile firstToken) >>= (@?= 200)
  statusOf (logIn "pw") >>= (@?= 200)
  -- A right one ends every other session of the account and rotates the caller's: the old token
  -- stops working and the response holds a new one. No one else's sessions are touched.
  accepted <- changePassword firstToken "pw" "new password"
  statusCode (simpleStatus accepted) @?= 200
  rotated <- sessionIn accepted
  assertBool "the caller gets a different token" (rotated /= firstToken)
  statusOf (profile firstToken) >>= (@?= 401)
  statusOf (profile secondToken) >>= (@?= 401)
  statusOf (profile rotated) >>= (@?= 200)
  statusOf (profile otherToken) >>= (@?= 200)
  statusOf (logIn "pw") >>= (@?= 401)
  newSession <- logIn "new password"
  statusCode (simpleStatus newSession) @?= 200
  sessionIn newSession >>= \token -> statusOf (profile token) >>= (@?= 200)

sessionIn :: SResponse -> IO Text
sessionIn response = case decode (simpleBody response) of
  Just (Object fields) | Just (String token) <- KeyMap.lookup "session" fields -> pure token
  _ -> assertFailure ("no session in " <> show (simpleBody response))

-- At least 8 and at most 255 code points, counted as characters and not bytes, with no other rules
passwordPolicy :: IO ()
passwordPolicy = withAppAndServer $ \app testServer -> do
  (token, _) <- signUpBearer testServer "ada"
  let signUpWith name invite password =
        expect app methodPost "/rpc" jsonHeaders (encode (object ["account" .= object ["command" .= ("signUp" :: Text), "invite" .= (invite :: Text), "username" .= (name :: Text), "password" .= (password :: Text), "timeZone" .= ("Europe/Berlin" :: Text), "deliverSessionAs" .= ("token" :: Text)]]))
      changeTo new = expect app methodPost "/rpc" (jsonHeaders <> bearerHeader token) (encode (object ["profile" .= object ["command" .= ("changePassword" :: Text), "currentPassword" .= ("pw" :: Text), "newPassword" .= (new :: Text)]]))
      tooShort = responseBody . ChangePasswordRefused . NewPasswordRejected
      replicated n character = Text.replicate n (Text.singleton character)
  -- Seven characters are too short, eight are enough, whatever they are
  seven <- issueInvite testServer >>= \invite -> signUpWith "cara" invite (replicated 7 'x')
  statusCode (simpleStatus seven) @?= 422
  jsonEq (responseBody (SignUpRefused (SignUpPasswordRejected PasswordTooShort))) seven
  -- Eight emoji are 32 bytes and 8 characters
  emoji <- issueInvite testServer >>= \invite -> signUpWith "dora" invite (replicated 8 '\x1F600')
  statusCode (simpleStatus emoji) @?= 200
  -- Seven emoji are 28 bytes, long enough for a byte count, and still too short
  shortEmoji <- issueInvite testServer >>= \invite -> signUpWith "emil" invite (replicated 7 '\x1F600')
  statusCode (simpleStatus shortEmoji) @?= 422
  -- 255 characters are allowed, 256 are not, and the check comes before any hashing or invite lookup
  longest <- issueInvite testServer >>= \invite -> signUpWith "fay" invite (replicated 255 '\x00E9')
  statusCode (simpleStatus longest) @?= 200
  tooLong <- signUpWith "gus" "no such invite" (replicated 256 '\x00E9')
  statusCode (simpleStatus tooLong) @?= 422
  jsonEq (responseBody (SignUpRefused (SignUpPasswordRejected PasswordTooLong))) tooLong
  -- The same bounds apply to a new password, and a refused one changes nothing
  short <- changeTo (replicated 7 'y')
  statusCode (simpleStatus short) @?= 422
  jsonEq (tooShort PasswordTooShort) short
  long <- changeTo (replicated 256 'y')
  statusCode (simpleStatus long) @?= 422
  jsonEq (tooShort PasswordTooLong) long
  fine <- changeTo (replicated 255 'y')
  statusCode (simpleStatus fine) @?= 200

day :: NominalDiffTime
day = 86400

-- helpers -------------------------------------------------------------

withApp :: (Application -> IO a) -> IO a
withApp action = withAppAndServer (\app _ -> action app)

withAppAndServer :: (Application -> TestServer -> IO a) -> IO a
withAppAndServer action = withTestServer $ \testServer ->
  action
    ( application
        (testEnv testServer (AllowedOrigin "https://app.whorlytail.test"))
    )
    testServer

jsonHeaders :: [Header]
jsonHeaders = [("Content-Type", "application/json")]

bearerHeader :: Text -> [Header]
bearerHeader token = [("Authorization", "Bearer " <> encodeUtf8 token)]

lazy :: ByteString -> LazyByteString.ByteString
lazy = LazyByteString.fromStrict

setGoal :: Text -> Text -> Text -> LazyByteString.ByteString
setGoal plan goal title =
  encode (object ["backlog" .= object ["plan" .= plan, "command" .= ("setGoal" :: Text), "goal" .= goal, "title" .= title, "description" .= ("" :: Text)]])

addEdge :: Text -> Text -> Text -> LazyByteString.ByteString
addEdge plan blocker blocked =
  encode (object ["backlog" .= object ["plan" .= plan, "command" .= ("addDependencyEdge" :: Text), "blocker" .= blocker, "blocked" .= blocked]])

setParent :: Text -> Text -> Text -> LazyByteString.ByteString
setParent plan child parent =
  encode (object ["backlog" .= object ["plan" .= plan, "command" .= ("setParent" :: Text), "child" .= child, "parent" .= parent]])

setState :: Text -> Text -> Text -> LazyByteString.ByteString
setState plan goal state =
  encode (object ["backlog" .= object ["plan" .= plan, "command" .= ("setState" :: Text), "goal" .= goal, "state" .= state]])

backlogQuery :: Text -> Text -> LazyByteString.ByteString
backlogQuery plan queryName =
  encode (object ["backlog" .= object ["plan" .= plan, "query" .= queryName]])

expect :: Application -> Method -> ByteString -> [Header] -> LazyByteString.ByteString -> IO SResponse
expect app method path headers body =
  runSession
    ( srequest
        SRequest
          { simpleRequest = setPath defaultRequest {requestMethod = method, requestHeaders = headers} path,
            simpleRequestBody = body
          }
    )
    app

expectJson :: Application -> Method -> ByteString -> [Header] -> LazyByteString.ByteString -> Int -> (Value -> Bool) -> IO ()
expectJson app method path headers body code predicate = do
  response <- expect app method path headers body
  statusCode (simpleStatus response) @?= code
  case decode (simpleBody response) of
    Nothing -> assertFailure ("expected JSON, got " <> show (simpleBody response))
    Just value -> assertBool ("unexpected body " <> show value) (predicate value)

jsonEq :: Value -> SResponse -> IO ()
jsonEq expected response = case decode (simpleBody response) of
  Just value -> value @?= expected
  Nothing -> assertFailure ("expected JSON, got " <> show (simpleBody response))

has :: Key -> Value -> Bool
has key (Object fields) = KeyMap.member key fields
has _ _ = False

errorField :: Key -> Value -> Bool
errorField key (Object fields) = case KeyMap.lookup "error" fields of
  Just (Object detail) -> KeyMap.member key detail
  _ -> False
errorField _ _ = False

isArray :: Value -> Bool
isArray (Array _) = True
isArray _ = False
