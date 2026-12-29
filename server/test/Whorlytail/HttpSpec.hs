{-# LANGUAGE AllowAmbiguousTypes #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.HttpSpec (tests) where

import Control.Concurrent (forkIO)
import Control.Concurrent.MVar (newEmptyMVar, putMVar, takeMVar)
import Control.Exception (SomeException, try)
import Control.Monad (forM_, replicateM)
import Autodocodec (HasCodec, parseJSONViaCodec, toJSONViaCodec)
import Data.Aeson (Object, Value (..), decode, eitherDecodeFileStrict, encode, object, toJSON, withObject, (.:), (.=))
import Data.Aeson.Types (Parser, parseEither, parseMaybe)
import Data.Aeson.Key (Key)
import Data.Aeson.KeyMap qualified as KeyMap
import Data.ByteString (ByteString)
import Data.ByteString qualified as ByteString
import Data.ByteString.Lazy qualified as LazyByteString
import Data.Either (isLeft)
import Data.Foldable (for_, toList)
import Data.HashMap.Strict qualified as HashMap
import Data.IORef (newIORef, readIORef, writeIORef)
import Data.List (inits, partition, tails)
import Data.Map.Strict qualified as Map
import Data.Set qualified as Set
import Data.Text (Text)
import Data.Text qualified as Text
import Data.Text.Encoding (decodeUtf8Lenient, encodeUtf8)
import Data.Time (NominalDiffTime)
import Data.UUID.Types qualified as UUID
import Database.SQLite.Simple (Only (..), execute)
import Network.HTTP.Types (Header, Method, methodGet, methodPost, statusCode)
import Network.Wai
  ( Application,
    RequestBodyLength (KnownLength),
    defaultRequest,
    requestBodyLength,
    requestHeaders,
    requestMethod,
    setRequestBodyChunks,
  )
import Network.Wai.Test (SRequest (..), SResponse (..), request, runSession, setPath, simpleBody, simpleStatus, srequest)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Whorlytail.Accounts.Types
  ( ChangePasswordRejection (..),
    PasswordRejection (..),
    SignUpRejection (..),
    Username (..),
  )
import Whorlytail.Api.BacklogCommandResult (encodeBatchRejection)
import Whorlytail.Api.Errors (ApiError (..), maxRequestBodyBytes, responseBody)
import Whorlytail.Api.Handlers (application)
import Whorlytail.Api.Uri (UriContext (..), planUris, renderCycleUri, renderGoalUri, renderPlanUri, renderTrackUri)
import Whorlytail.Backlog (DependencyCycleError (..), DependencyEdge (..), GoalNotFoundError (..), InvalidBacklogError (..), Uid (..))
import Whorlytail.BacklogCommand (BatchRejection (..), CommandFailure (..))
import Whorlytail.Json (PlanIds (..), blockRows)
import Data.List.NonEmpty (NonEmpty ((:|)))
import Whorlytail.Config (AllowedOrigins (..), ServerName (..))
import Whorlytail.Tenant.Db (planConnection)
import Whorlytail.TestAccounts
import Whorlytail.Wire.Command (backlogCommandUnion)
import Whorlytail.Wire.Request (WireCommandRequest, WireQueryRequest)
import Whorlytail.Wire.Union (CommandUnion (..))

tests :: TestTree
tests =
  testGroup
    "HTTP status classes"
    [ testCase "POST /query without a token is 401, even with an empty or garbage body" queryAuthBeforeBody,
      testCase "an oversized body is 413 before authentication" oversizedBodyIsRefusedBeforeAuth,
      testCase "a missing or wrong Content-Type is 415 JSON after a session is accepted" contentTypeIsTyped,
      testCase "a missing Content-Type on a session-less account command is 415 JSON" accountContentTypeIsTyped,
      testCase "non-JSON bodies and unknown paths and methods are typed JSON" protocolErrorsAreTyped,
      testCase "GET /health is 204 without a session" healthNeedsNoSession,
      testCase "accepted work is 200, domain refusals and conflicts use the mapped 4xx" domainStatuses,
      testCase "a corrupt log is 500 JSON with no internal detail" internalErrorsAreOpaque,
      testCase "signUp requires a zone from the bundled tz database" signUpRequiresZone,
      testCase "the account's zone is read and changed through the profile" profileZone,
      testCase "a plan's zone overrides the account's, and clearing it falls back" planZoneOverridesAccountZone,
      testCase "a plan keeps its accent and a deleted plan's id starts empty" planAccentAndDeletion,
      testCase "every response says no-store" responsesAreNotCached,
      testCase "working-data writes repeat by key and reject a stale version" conditionalWrites,
      testCase "a bulk command is one versioned write, and a failure writes nothing" bulkCommand,
      testCase "tracks, cycles, schedule, and dues share the plan log" tracksCyclesScheduleAndDues,
      testCase "a plan snapshot query returns every slice at one version" planSnapshotQuery,
      testCase "review notes persist and refuse a missing cycle" reviewNotesPersist,
      testCase "an unexpected field is a malformed request" unexpectedFieldIsRejected,
      testCase "the server takes every request in the wire fixtures" requestFixturesAreAccepted,
      testCase "the server refuses as malformed exactly what the published request codecs refuse" refusalsMatchTheCodecs,
      testCase "an expired session is 401 sessionExpired, distinct from an unknown token" expiredSessionIsTyped,
      testCase "use over HTTP slides the expiry, and idleness ends it" useSlidesExpiryOverHttp,
      testCase "changing the password ends the other sessions and rotates the caller's" changePasswordEndsSessions,
      testCase "passwords have 8 to 255 characters, counted as code points" passwordPolicy,
      testCase "concurrent plan queries against one plan do not fail with SQLITE_BUSY" concurrentPlanQueriesDoNotBusy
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

oversizedBodyIsRefusedBeforeAuth :: IO ()
oversizedBodyIsRefusedBeforeAuth = withApp $ \app -> do
  let oversize = LazyByteString.replicate (fromIntegral maxRequestBodyBytes + 1) 120
  tooLargeQuery <- expect app methodPost "/query" [] oversize
  statusCode (simpleStatus tooLargeQuery) @?= 413
  jsonEq (responseBody PayloadTooLarge) tooLargeQuery
  tooLargeRpc <- expect app methodPost "/rpc" [] oversize
  statusCode (simpleStatus tooLargeRpc) @?= 413
  jsonEq (responseBody PayloadTooLarge) tooLargeRpc
  declaredOversizedIsRefusedWithoutReading app

declaredOversizedIsRefusedWithoutReading :: Application -> IO ()
declaredOversizedIsRefusedWithoutReading app = do
  pulled <- newIORef False
  let chunks = do
        writeIORef pulled True
        pure ByteString.empty
      req =
        setRequestBodyChunks chunks $
          setPath
            defaultRequest
              { requestMethod = methodPost,
                requestBodyLength = KnownLength (fromIntegral maxRequestBodyBytes + 1)
              }
            "/query"
  response <- runSession (request req) app
  statusCode (simpleStatus response) @?= 413
  jsonEq (responseBody PayloadTooLarge) response
  wasPulled <- readIORef pulled
  wasPulled @?= False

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

healthNeedsNoSession :: IO ()
healthNeedsNoSession = withApp $ \app -> do
  healthy <- expect app methodGet "/health" [] ""
  statusCode (simpleStatus healthy) @?= 204
  simpleBody healthy @?= ""
  expectJson app methodPost "/health" [] "" 405 (errorField "methodNotAllowed")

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
  expectJson app methodPost "/query" adaAuth (encode (object ["plans" .= object ["query" .= ("listPlans" :: Text)]])) 200 (has "version")
  _ <- expectJson app methodPost "/rpc" adaAuth (setGoal planUri goalA "a" "g1" 0) 200 (has "accepted")
  _ <- expectJson app methodPost "/rpc" adaAuth (setGoal planUri goalB "b" "g2" 1) 200 (has "accepted")
  _ <- expectJson app methodPost "/rpc" adaAuth (addEdge planUri goalA goalB "e1" 2) 200 (has "accepted")
  expectJson app methodPost "/rpc" adaAuth (addEdge planUri goalB goalA "e2" 3) 422 (has "rejected")
  expectJson app methodPost "/query" bobAuth (encode (object ["plan" .= object ["plan" .= bobPlanUri, "query" .= ("goals" :: Text)]])) 404 (errorField "planNotFound")
  expectJson app methodPost "/rpc" bobAuth (encode (object ["plans" .= object ["command" .= ("createPlan" :: Text), "plan" .= bobPlanUri, "name" .= ("mine" :: Text), "idempotencyKey" .= ("bob-create" :: Text), "version" .= (0 :: Int)]])) 409 (has "rejected")
  expectJson app methodPost "/rpc" bobAuth (encode (object ["plans" .= object ["command" .= ("renamePlan" :: Text), "plan" .= bobPlanUri, "name" .= ("mine" :: Text), "idempotencyKey" .= ("bob-rename" :: Text), "version" .= (0 :: Int)]])) 404 (has "rejected")
  invite <- issueInvite testServer
  expectJson app methodPost "/rpc" jsonHeaders (encode (object ["account" .= object ["command" .= ("signUp" :: Text), "invite" .= invite, "username" .= ("Ada " :: Text), "password" .= ("a long enough password" :: Text), "timeZone" .= ("Europe/Berlin" :: Text), "deliverSessionAs" .= ("token" :: Text)]])) 400 (has "rejected")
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
      setTimeZone auth key version zone = expect app methodPost "/rpc" auth (encode (object ["profile" .= object ["command" .= ("setTimeZone" :: Text), "timeZone" .= (zone :: Text), "idempotencyKey" .= (key :: Text), "version" .= (version :: Int)]]))
      account name zone version = object ["version" .= (version :: Int), "result" .= object ["username" .= (name :: Text), "timeZone" .= (zone :: Text), "email" .= Null]]
  profile adaAuth (== account "ada" "Asia/Tokyo" 0)
  accepted <- setTimeZone adaAuth "ada-zone" 0 "America/New_York"
  statusCode (simpleStatus accepted) @?= 200
  profile adaAuth (== account "ada" "America/New_York" 1)
  refused <- setTimeZone adaAuth "ada-mars" 1 "Mars/Base"
  statusCode (simpleStatus refused) @?= 400
  jsonEq (object ["rejected" .= ("timeZoneInvalid" :: Text), "version" .= (1 :: Int)]) refused
  profile adaAuth (== account "ada" "America/New_York" 1)
  profile bobAuth (== account "bob" "Europe/Berlin" 0)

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
      planCommand context target command key version fields = encode (object ["plans" .= object (["command" .= (command :: Text), "plan" .= renderPlanUri context target, "idempotencyKey" .= (key :: Text), "version" .= (version :: Int)] <> fields)])
      setPlanZone auth context target key version zone = expect app methodPost "/rpc" auth (planCommand context target "setPlanTimeZone" key version ["timeZone" .= (zone :: Text)])
      clearPlanZone auth context target key version = expect app methodPost "/rpc" auth (planCommand context target "clearPlanTimeZone" key version [])
      setAccountZone zone = expectJson app methodPost "/rpc" adaAuth (encode (object ["profile" .= object ["command" .= ("setTimeZone" :: Text), "timeZone" .= (zone :: Text), "idempotencyKey" .= ("ada-account-zone" :: Text), "version" .= (3 :: Int)]])) 200 (has "accepted")
      listed = do
        response <- expect app methodPost "/query" adaAuth (encode (object ["plans" .= object ["query" .= ("listPlans" :: Text)]]))
        statusCode (simpleStatus response) @?= 200
        case decode (simpleBody response) >>= parseMaybe listedZones of
          Just zones -> pure zones
          Nothing -> assertFailure ("unexpected listing " <> show (simpleBody response))
      zonesOf :: Value -> Parser (Maybe Text, Text)
      zonesOf = withObject "plan" $ \fields -> (,) <$> fields .: "timeZone" <*> fields .: "effectiveTimeZone"
      listedZones = withObject "listing" $ \fields -> fields .: "result" >>= traverse zonesOf
  listed >>= (@?= [(Nothing, "Asia/Tokyo"), (Nothing, "Asia/Tokyo")])
  set <- setPlanZone adaAuth adaContext plan "set-plan" 2 "America/New_York"
  statusCode (simpleStatus set) @?= 200
  listed >>= (@?= [(Just "America/New_York", "America/New_York"), (Nothing, "Asia/Tokyo")])
  setAccountZone "Europe/Berlin"
  listed >>= (@?= [(Just "America/New_York", "America/New_York"), (Nothing, "Europe/Berlin")])
  cleared <- clearPlanZone adaAuth adaContext plan "clear-plan" 4
  statusCode (simpleStatus cleared) @?= 200
  listed >>= (@?= [(Nothing, "Europe/Berlin"), (Nothing, "Europe/Berlin")])
  invalid <- setPlanZone adaAuth adaContext plan "bad-plan-zone" 5 "Mars/Base"
  statusCode (simpleStatus invalid) @?= 400
  jsonEq (object ["rejected" .= ("timeZoneInvalid" :: Text), "version" .= (5 :: Int)]) invalid
  foreignSet <- setPlanZone bobAuth bobContext other "bob-set" 0 "Asia/Tokyo"
  statusCode (simpleStatus foreignSet) @?= 404
  jsonEq (object ["rejected" .= ("unknownPlan" :: Text), "version" .= (0 :: Int)]) foreignSet
  foreignClear <- clearPlanZone bobAuth bobContext other "bob-clear" 0
  statusCode (simpleStatus foreignClear) @?= 404
  jsonEq (object ["rejected" .= ("unknownPlan" :: Text), "version" .= (0 :: Int)]) foreignClear
  listed >>= (@?= [(Nothing, "Europe/Berlin"), (Nothing, "Europe/Berlin")])

planAccentAndDeletion :: IO ()
planAccentAndDeletion = withAppAndServer $ \app testServer -> do
  (adaToken, ada) <- signUpBearer testServer "ada"
  (bobToken, _) <- signUpBearer testServer "bob"
  plan <- newPlan testServer ada 1
  let adaAuth = jsonHeaders <> bearerHeader adaToken
      bobAuth = jsonHeaders <> bearerHeader bobToken
      adaContext = UriContext (Username "ada") (ServerName "whorlytail.test")
      bobContext = UriContext (Username "bob") (ServerName "whorlytail.test")
      planUri = renderPlanUri adaContext plan
      goal = renderGoalUri adaContext plan (Uid (UUID.fromWords64 0 1))
      planCommand context command key version fields = encode (object ["plans" .= object (["command" .= (command :: Text), "plan" .= renderPlanUri context plan, "idempotencyKey" .= (key :: Text), "version" .= (version :: Int)] <> fields)])
      send command key version fields = expectJson app methodPost "/rpc" adaAuth (planCommand adaContext command key version fields) 200 (has "accepted")
      accentOf :: Value -> Parser (Maybe Text)
      accentOf = withObject "plan" (.: "accent")
      listedAccents = withObject "listing" $ \fields -> fields .: "result" >>= traverse accentOf
      listed = do
        response <- expect app methodPost "/query" adaAuth (encode (object ["plans" .= object ["query" .= ("listPlans" :: Text)]]))
        case decode (simpleBody response) >>= parseMaybe listedAccents of
          Just accents -> pure accents
          Nothing -> assertFailure ("unexpected listing " <> show (simpleBody response))
      goals = expect app methodPost "/query" adaAuth (encode (object ["plan" .= object ["plan" .= planUri, "query" .= ("goals" :: Text)]]))
      mentions text response = text `Text.isInfixOf` decodeUtf8Lenient (LazyByteString.toStrict (simpleBody response))
  listed >>= (@?= [Nothing])
  send "setPlanAccent" "accent" 1 ["accent" .= ("plum" :: Text)]
  listed >>= (@?= [Just "plum"])
  send "clearPlanAccent" "unaccent" 2 []
  listed >>= (@?= [Nothing])
  expectJson app methodPost "/rpc" adaAuth (setGoal planUri goal "kept" "goal-1" 0) 200 (has "accepted")
  foreignDelete <- expect app methodPost "/rpc" bobAuth (planCommand bobContext "deletePlan" "bob-delete" 0 [])
  statusCode (simpleStatus foreignDelete) @?= 404
  staleDelete <- expect app methodPost "/rpc" adaAuth (planCommand adaContext "deletePlan" "stale-delete" 0 [])
  statusCode (simpleStatus staleDelete) @?= 412
  goals >>= assertBool "a refused deletion keeps the plan" . mentions "kept"
  send "deletePlan" "delete" 3 []
  listed >>= (@?= [])
  send "createPlan" "again" 4 ["name" .= ("Again" :: Text)]
  send "deletePlan" "delete" 3 []
  listed >>= (@?= [Nothing])
  recreated <- goals
  statusCode (simpleStatus recreated) @?= 200
  assertBool "a plan created again starts empty" (not (mentions "kept" recreated))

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
      body = encode (object ["plan" .= object ["plan" .= renderPlanUri context plan, "query" .= ("goals" :: Text)]])
  response <- expect app methodPost "/query" (jsonHeaders <> bearerHeader token) body
  statusCode (simpleStatus response) @?= 500
  jsonEq (responseBody Internal) response
  assertBool "500 must not include the log detail" $
    not ("explode" `Text.isInfixOf` decodeUtf8Lenient (LazyByteString.toStrict (simpleBody response)))

conditionalWrites :: IO ()
conditionalWrites = withAppAndServer $ \app testServer -> do
  (token, session) <- signUpBearer testServer "ada"
  plan <- newPlan testServer session 1
  let auth = jsonHeaders <> bearerHeader token
      context = UriContext (Username "ada") (ServerName "whorlytail.test")
      planUri = renderPlanUri context plan
      goal = renderGoalUri context plan (Uid (UUID.fromWords64 0 1))
      profile = encode (object ["profile" .= object ["query" .= ("account" :: Text)]])
      zone key version zoneName =
        encode
          ( object
              [ "profile"
                  .= object
                    [ "command" .= ("setTimeZone" :: Text),
                      "timeZone" .= (zoneName :: Text),
                      "idempotencyKey" .= (key :: Text),
                      "version" .= (version :: Int)
                    ]
              ]
          )
  expectJson app methodPost "/query" auth profile 200 (== object ["version" .= (1 :: Int), "result" .= object ["username" .= ("ada" :: Text), "timeZone" .= ("Europe/Berlin" :: Text), "email" .= Null]])
  expectJson app methodPost "/rpc" auth (zone "zone-1" 1 "America/New_York") 200 (== object ["accepted" .= Null, "version" .= (2 :: Int)])
  expectJson app methodPost "/rpc" auth (zone "zone-1" 0 "Asia/Tokyo") 200 (== object ["accepted" .= Null, "version" .= (2 :: Int)])
  expectJson app methodPost "/query" auth profile 200 (== object ["version" .= (2 :: Int), "result" .= object ["username" .= ("ada" :: Text), "timeZone" .= ("America/New_York" :: Text), "email" .= Null]])
  expectJson app methodPost "/query" auth (encode (object ["profile" .= object ["query" .= ("account" :: Text), "version" .= (2 :: Int)]])) 200 (== object ["unmodified" .= Null, "version" .= (2 :: Int)])
  stale <- expect app methodPost "/rpc" auth (zone "zone-2" 0 "Europe/Berlin")
  statusCode (simpleStatus stale) @?= 412
  jsonEq (responseBody (VersionMismatch 2)) stale
  expectJson app methodPost "/rpc" auth (encode (object ["profile" .= object ["command" .= ("setTimeZone" :: Text), "timeZone" .= ("Asia/Tokyo" :: Text)]])) 400 (errorField "malformedRequest")
  _ <- expectJson app methodPost "/rpc" auth (setGoal planUri goal "first" "goal-1" 0) 200 (== object ["accepted" .= Null, "version" .= (1 :: Int)])
  expectJson app methodPost "/rpc" auth (setGoal planUri goal "second" "goal-1" 0) 200 (== object ["accepted" .= Null, "version" .= (1 :: Int)])
  goals <- expect app methodPost "/query" auth (encode (object ["plan" .= object ["plan" .= planUri, "query" .= ("goals" :: Text)]]))
  statusCode (simpleStatus goals) @?= 200
  assertBool "the repeated key must not apply the new title" $
    "first" `Text.isInfixOf` decodeUtf8Lenient (LazyByteString.toStrict (simpleBody goals))
      && not ("second" `Text.isInfixOf` decodeUtf8Lenient (LazyByteString.toStrict (simpleBody goals)))
  mismatch <- expect app methodPost "/rpc" auth (encode (object ["plan" .= object ["plan" .= planUri, "command" .= ("setGoal" :: Text), "goal" .= goal, "title" .= ("third" :: Text), "description" .= ("" :: Text), "idempotencyKey" .= ("goal-2" :: Text), "version" .= (0 :: Int)]]))
  statusCode (simpleStatus mismatch) @?= 412
  jsonEq (responseBody (VersionMismatch 1)) mismatch

bulkCommand :: IO ()
bulkCommand = withAppAndServer $ \app testServer -> do
  (token, session) <- signUpBearer testServer "ada"
  plan <- newPlan testServer session 1
  let auth = jsonHeaders <> bearerHeader token
      context = UriContext (Username "ada") (ServerName "whorlytail.test")
      planUri = renderPlanUri context plan
      ids = planUris context plan
      goal goalId = renderGoalUri context plan goalId
      goalA = Uid (UUID.fromWords64 0 1)
      goalB = Uid (UUID.fromWords64 0 2)
      goalC = Uid (UUID.fromWords64 0 3)
      goalD = Uid (UUID.fromWords64 0 4)
      missing = Uid (UUID.fromWords64 0 9)
      edge from to =
        object
          [ "command" .= ("addDependencyEdge" :: Text),
            "edge" .= object ["blocker" .= goal from, "blocked" .= goal to]
          ]
      remove from to =
        object
          [ "command" .= ("removeDependencyEdge" :: Text),
            "edge" .= object ["blocker" .= goal from, "blocked" .= goal to]
          ]
      setStatus goalId = object ["command" .= ("setState" :: Text), "state" .= ("completed" :: Text), "goal" .= goal goalId]
      describe goalId title = object ["command" .= ("setGoal" :: Text), "goal" .= goal goalId, "title" .= (title :: Text), "description" .= ("" :: Text)]
      bulk key version commands =
        encode
          ( object
              [ "plan"
                  .= object
                    [ "plan" .= planUri,
                      "command" .= ("bulk" :: Text),
                      "commands" .= commands,
                      "idempotencyKey" .= (key :: Text),
                      "version" .= (version :: Int)
                    ]
              ]
          )
      blocksQuery = encode (object ["plan" .= object ["plan" .= planUri, "query" .= ("blocks" :: Text)]])
      goalsQuery = encode (object ["plan" .= object ["plan" .= planUri, "query" .= ("goals" :: Text)]])
      postRpc body = expect app methodPost "/rpc" auth body
      expectBlocks version blockMap = do
        response <- expect app methodPost "/query" auth blocksQuery
        statusCode (simpleStatus response) @?= 200
        jsonEq (object ["version" .= (version :: Int), "result" .= blockRows (planGoalIds ids) blockMap]) response
      refused version rejection response = do
        statusCode (simpleStatus response) @?= 422
        jsonEq (responseBody (RefusedAt version (BacklogRefused (encodeBatchRejection ids rejection)))) response
  _ <- expectJson app methodPost "/rpc" auth (setGoal planUri (goal goalA) "a" "g1" 0) 200 (has "accepted")
  _ <- expectJson app methodPost "/rpc" auth (setGoal planUri (goal goalB) "b" "g2" 1) 200 (has "accepted")
  _ <- expectJson app methodPost "/rpc" auth (addEdge planUri (goal goalA) (goal goalB) "e1" 2) 200 (has "accepted")
  accepted <- postRpc (bulk "rewire" 3 [edge goalB goalA, setStatus goalA, remove goalA goalB])
  statusCode (simpleStatus accepted) @?= 200
  jsonEq (object ["accepted" .= Null, "version" .= (4 :: Int)]) accepted
  expectBlocks 4 (Map.singleton goalB (Set.singleton goalA))
  repeated <- postRpc (bulk "rewire" 0 [describe goalC "should-not-land"])
  statusCode (simpleStatus repeated) @?= 200
  jsonEq (object ["accepted" .= Null, "version" .= (4 :: Int)]) repeated
  goals <- expect app methodPost "/query" auth goalsQuery
  statusCode (simpleStatus goals) @?= 200
  assertBool "the repeated key must not create the new goal" $
    not (goal goalC `Text.isInfixOf` decodeUtf8Lenient (LazyByteString.toStrict (simpleBody goals)))
  stale <- postRpc (bulk "later" 0 [describe goalC "later"])
  statusCode (simpleStatus stale) @?= 412
  jsonEq (responseBody (VersionMismatch 4)) stale
  later <- postRpc (bulk "later" 4 [setStatus goalB])
  statusCode (simpleStatus later) @?= 200
  jsonEq (object ["accepted" .= Null, "version" .= (5 :: Int)]) later
  cyclic <- postRpc (bulk "cycle" 5 [edge goalA goalB])
  refused 5 (InvalidFinalState (CyclicBlocks (DependencyCycle [goalB `Blocks` goalA, goalA `Blocks` goalB]))) cyclic
  expectBlocks 5 (Map.singleton goalB (Set.singleton goalA))
  retried <- postRpc (bulk "cycle" 5 [describe goalC "c"])
  statusCode (simpleStatus retried) @?= 200
  jsonEq (object ["accepted" .= Null, "version" .= (6 :: Int)]) retried
  alone <-
    postRpc
      ( encode
          ( object
              [ "plan"
                  .= object
                    [ "plan" .= planUri,
                      "command" .= ("setState" :: Text),
                      "state" .= ("completed" :: Text),
                      "goal" .= goal missing,
                      "idempotencyKey" .= ("solo-missing" :: Text),
                      "version" .= (6 :: Int)
                    ]
              ]
          )
      )
  statusCode (simpleStatus alone) @?= 422
  jsonEq (responseBody (RefusedAt 6 (BacklogRefused (object ["goalNotFound" .= goal missing])))) alone
  failed <- postRpc (bulk "missing" 6 [describe goalD "d", setStatus missing])
  refused 6 (CommandFailed 1 (FailedGoalNotFound (GoalNotFound missing))) failed
  goalsAfter <- expect app methodPost "/query" auth goalsQuery
  statusCode (simpleStatus goalsAfter) @?= 200
  case decode (simpleBody goalsAfter) of
    Just (Object fields) | KeyMap.lookup "version" fields == Just (Number 6) -> pure ()
    other -> assertFailure ("expected version 6, got " <> show other)
  assertBool "the failed batch must not create its first goal" $
    not (goal goalD `Text.isInfixOf` decodeUtf8Lenient (LazyByteString.toStrict (simpleBody goalsAfter)))
  emptyBatch <- postRpc (bulk "empty" 6 ([] :: [Value]))
  statusCode (simpleStatus emptyBatch) @?= 200
  jsonEq (object ["accepted" .= Null, "version" .= (7 :: Int)]) emptyBatch
  expectBlocks 7 (Map.singleton goalB (Set.singleton goalA))
  missingVersion <-
    postRpc
      ( encode
          ( object
              [ "plan"
                  .= object
                    [ "plan" .= planUri,
                      "command" .= ("bulk" :: Text),
                      "commands" .= ([] :: [Value]),
                      "idempotencyKey" .= ("no-version" :: Text)
                    ]
              ]
          )
      )
  statusCode (simpleStatus missingVersion) @?= 400
  nested <- postRpc (bulk "nest" 7 [object ["command" .= ("bulk" :: Text), "commands" .= ([] :: [Value])]])
  statusCode (simpleStatus nested) @?= 400
  assertBool "a nested bulk is malformed" $
    "cannot be nested" `Text.isInfixOf` decodeUtf8Lenient (LazyByteString.toStrict (simpleBody nested))
  extra <-
    postRpc
      ( bulk
          "extra"
          7
          [ object
              [ "command" .= ("setGoal" :: Text),
                "goal" .= goal goalD,
                "title" .= ("d" :: Text),
                "description" .= ("" :: Text),
                "idempotencyKey" .= ("inner" :: Text),
                "version" .= (7 :: Int)
              ]
          ]
      )
  statusCode (simpleStatus extra) @?= 400
  assertBool "an unexpected field on an entry is rejected" $
    "unexpected" `Text.isInfixOf` decodeUtf8Lenient (LazyByteString.toStrict (simpleBody extra))
  expectBlocks 7 (Map.singleton goalB (Set.singleton goalA))

tracksCyclesScheduleAndDues :: IO ()
tracksCyclesScheduleAndDues = withAppAndServer $ \app testServer -> do
  (token, session) <- signUpBearer testServer "ada"
  plan <- newPlan testServer session 1
  let auth = jsonHeaders <> bearerHeader token
      context = UriContext (Username "ada") (ServerName "whorlytail.test")
      planUri = renderPlanUri context plan
      goal = renderGoalUri context plan (Uid (UUID.fromWords64 0 1))
      track = renderTrackUri context plan (Uid (UUID.fromWords64 0 2))
      cycleUri = renderCycleUri context plan (Uid (UUID.fromWords64 0 3))
      wall local =
        object
          [ "wall"
              .= object
                [ "local" .= (local :: Text),
                  "timeZone" .= ("Europe/Berlin" :: Text)
                ]
          ]
      interval start end =
        object
          [ "startTime" .= wall start,
            "endTime" .= wall end
          ]
      rpc body = expect app methodPost "/rpc" auth body
      query tag = expect app methodPost "/query" auth (encode (object ["plan" .= object ["plan" .= planUri, "query" .= (tag :: Text)]]))
  _ <- expectJson app methodPost "/rpc" auth (setGoal planUri goal "a" "g1" 0) 200 (has "accepted")
  acceptedTrack <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("addTrack" :: Text),
                    "track" .= track,
                    "index" .= (0 :: Int),
                    "idempotencyKey" .= ("track-1" :: Text),
                    "version" .= (1 :: Int)
                  ]
            ]
        )
  jsonEq (object ["accepted" .= Null, "version" .= (2 :: Int)]) acceptedTrack
  acceptedCycle <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("addCycle" :: Text),
                    "track" .= track,
                    "cycle" .= cycleUri,
                    "interval" .= interval "2026-12-08T00:00:00" "2026-12-15T00:00:00",
                    "idempotencyKey" .= ("cycle-1" :: Text),
                    "version" .= (2 :: Int)
                  ]
            ]
        )
  jsonEq (object ["accepted" .= Null, "version" .= (3 :: Int)]) acceptedCycle
  acceptedSchedule <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("setSchedule" :: Text),
                    "placement" .= object ["goal" .= goal, "cycle" .= cycleUri],
                    "idempotencyKey" .= ("schedule-1" :: Text),
                    "version" .= (3 :: Int)
                  ]
            ]
        )
  jsonEq (object ["accepted" .= Null, "version" .= (4 :: Int)]) acceptedSchedule
  acceptedDue <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("setDue" :: Text),
                    "goal" .= goal,
                    "due" .= wall "2026-12-12T17:00:00",
                    "idempotencyKey" .= ("due-1" :: Text),
                    "version" .= (4 :: Int)
                  ]
            ]
        )
  jsonEq (object ["accepted" .= Null, "version" .= (5 :: Int)]) acceptedDue
  tracks <- query "tracks"
  jsonEq
    ( object
        [ "version" .= (5 :: Int),
          "result"
            .= [ object
                   [ "track" .= track,
                     "cycles"
                       .= [ object
                              [ "cycle" .= cycleUri,
                                "interval" .= interval "2026-12-08T00:00:00" "2026-12-15T00:00:00"
                              ]
                          ]
                   ]
               ]
        ]
    )
    tracks
  schedule <- query "schedule"
  jsonEq
    ( object
        [ "version" .= (5 :: Int),
          "result" .= [object ["goal" .= goal, "cycle" .= cycleUri]]
        ]
    )
    schedule
  dues <- query "dues"
  jsonEq
    ( object
        [ "version" .= (5 :: Int),
          "result" .= [object ["goal" .= goal, "due" .= wall "2026-12-12T17:00:00"]]
        ]
    )
    dues
  missingTrack <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("moveCycle" :: Text),
                    "cycle" .= cycleUri,
                    "track" .= renderTrackUri context plan (Uid (UUID.fromWords64 0 99)),
                    "idempotencyKey" .= ("move-missing" :: Text),
                    "version" .= (5 :: Int)
                  ]
            ]
        )
  jsonEq
    ( object
        [ "rejected"
            .= object
              ["trackNotFound" .= renderTrackUri context plan (Uid (UUID.fromWords64 0 99))],
          "version" .= (5 :: Int)
        ]
    )
    missingTrack

planSnapshotQuery :: IO ()
planSnapshotQuery = withAppAndServer $ \app testServer -> do
  (token, session) <- signUpBearer testServer "ada"
  plan <- newPlan testServer session 1
  let auth = jsonHeaders <> bearerHeader token
      context = UriContext (Username "ada") (ServerName "whorlytail.test")
      planUri = renderPlanUri context plan
      goal = renderGoalUri context plan (Uid (UUID.fromWords64 0 1))
      track = renderTrackUri context plan (Uid (UUID.fromWords64 0 2))
      cycleUri = renderCycleUri context plan (Uid (UUID.fromWords64 0 3))
      wall local =
        object
          [ "wall"
              .= object
                [ "local" .= (local :: Text),
                  "timeZone" .= ("Europe/Berlin" :: Text)
                ]
          ]
      interval start end =
        object
          [ "startTime" .= wall start,
            "endTime" .= wall end
          ]
      rpc body = expect app methodPost "/rpc" auth body
      snapshotQuery version =
        encode
          ( object
              [ "plan"
                  .= object
                    ( ["plan" .= planUri, "query" .= ("snapshot" :: Text)]
                        <> maybe [] (\v -> ["version" .= (v :: Int)]) version
                    )
              ]
          )
  _ <- expectJson app methodPost "/rpc" auth (setGoal planUri goal "a" "g1" 0) 200 (has "accepted")
  _ <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("addTrack" :: Text),
                    "track" .= track,
                    "index" .= (0 :: Int),
                    "idempotencyKey" .= ("snap-track" :: Text),
                    "version" .= (1 :: Int)
                  ]
            ]
        )
  _ <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("addCycle" :: Text),
                    "track" .= track,
                    "cycle" .= cycleUri,
                    "interval" .= interval "2026-12-08T00:00:00" "2026-12-15T00:00:00",
                    "idempotencyKey" .= ("snap-cycle" :: Text),
                    "version" .= (2 :: Int)
                  ]
            ]
        )
  _ <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("setSchedule" :: Text),
                    "placement" .= object ["goal" .= goal, "cycle" .= cycleUri],
                    "idempotencyKey" .= ("snap-schedule" :: Text),
                    "version" .= (3 :: Int)
                  ]
            ]
        )
  _ <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("setDue" :: Text),
                    "goal" .= goal,
                    "due" .= wall "2026-12-12T17:00:00",
                    "idempotencyKey" .= ("snap-due" :: Text),
                    "version" .= (4 :: Int)
                  ]
            ]
        )
  snapshot <- expect app methodPost "/query" auth (snapshotQuery Nothing)
  jsonEq
    ( object
        [ "version" .= (5 :: Int),
          "result"
            .= object
              [ "goals"
                  .= [ object
                         [ "goal" .= goal,
                           "title" .= ("a" :: Text),
                           "description" .= ("" :: Text),
                           "state" .= ("needsAction" :: Text)
                         ]
                     ],
                "blocks" .= ([] :: [Value]),
                "parents" .= ([] :: [Value]),
                "tracks"
                  .= [ object
                         [ "track" .= track,
                           "cycles"
                             .= [ object
                                    [ "cycle" .= cycleUri,
                                      "interval" .= interval "2026-12-08T00:00:00" "2026-12-15T00:00:00"
                                    ]
                                ]
                         ]
                     ],
                "schedule" .= [object ["goal" .= goal, "cycle" .= cycleUri]],
                "dues" .= [object ["goal" .= goal, "due" .= wall "2026-12-12T17:00:00"]],
                "cycleReviews" .= ([] :: [Value]),
                "goalOutcomes" .= ([] :: [Value]),
                "trackScales" .= ([] :: [Value])
              ]
        ]
    )
    snapshot
  unmodified <- expect app methodPost "/query" auth (snapshotQuery (Just 5))
  jsonEq (object ["unmodified" .= Null, "version" .= (5 :: Int)]) unmodified

reviewNotesPersist :: IO ()
reviewNotesPersist = withAppAndServer $ \app testServer -> do
  (token, session) <- signUpBearer testServer "ada"
  plan <- newPlan testServer session 1
  let auth = jsonHeaders <> bearerHeader token
      context = UriContext (Username "ada") (ServerName "whorlytail.test")
      planUri = renderPlanUri context plan
      goal = renderGoalUri context plan (Uid (UUID.fromWords64 0 1))
      track = renderTrackUri context plan (Uid (UUID.fromWords64 0 2))
      cycleUri = renderCycleUri context plan (Uid (UUID.fromWords64 0 3))
      missing = renderCycleUri context plan (Uid (UUID.fromWords64 0 9))
      wall local =
        object
          [ "wall"
              .= object
                [ "local" .= (local :: Text),
                  "timeZone" .= ("Europe/Berlin" :: Text)
                ]
          ]
      interval start end =
        object
          [ "startTime" .= wall start,
            "endTime" .= wall end
          ]
      rpc body = expect app methodPost "/rpc" auth body
      snapshot =
        encode
          ( object
              [ "plan" .= object ["plan" .= planUri, "query" .= ("snapshot" :: Text)]
              ]
          )
  _ <- expectJson app methodPost "/rpc" auth (setGoal planUri goal "a" "g1" 0) 200 (has "accepted")
  _ <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("addTrack" :: Text),
                    "track" .= track,
                    "index" .= (0 :: Int),
                    "idempotencyKey" .= ("review-track" :: Text),
                    "version" .= (1 :: Int)
                  ]
            ]
        )
  _ <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("addCycle" :: Text),
                    "track" .= track,
                    "cycle" .= cycleUri,
                    "interval" .= interval "2026-12-08T00:00:00" "2026-12-15T00:00:00",
                    "idempotencyKey" .= ("review-cycle" :: Text),
                    "version" .= (2 :: Int)
                  ]
            ]
        )
  refused <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("setCycleOutcome" :: Text),
                    "cycle" .= missing,
                    "outcome" .= ("nope" :: Text),
                    "idempotencyKey" .= ("review-missing" :: Text),
                    "version" .= (3 :: Int)
                  ]
            ]
        )
  statusCode (simpleStatus refused) @?= 422
  jsonEq
    ( object
        [ "rejected" .= object ["cycleNotFound" .= missing],
          "version" .= (3 :: Int)
        ]
    )
    refused
  _ <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("setCycleOutcome" :: Text),
                    "cycle" .= cycleUri,
                    "outcome" .= ("Shipped" :: Text),
                    "idempotencyKey" .= ("review-outcome" :: Text),
                    "version" .= (3 :: Int)
                  ]
            ]
        )
  _ <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("setGoalOutcome" :: Text),
                    "goal" .= goal,
                    "outcome" .= ("Kept" :: Text),
                    "idempotencyKey" .= ("review-goal" :: Text),
                    "version" .= (4 :: Int)
                  ]
            ]
        )
  _ <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("appendCycleRemark" :: Text),
                    "cycle" .= cycleUri,
                    "remark" .= object ["atMs" .= (10 :: Int), "text" .= ("hot" :: Text)],
                    "idempotencyKey" .= ("review-remark" :: Text),
                    "version" .= (5 :: Int)
                  ]
            ]
        )
  _ <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("appendCycleRemark" :: Text),
                    "cycle" .= cycleUri,
                    "remark" .= object ["atMs" .= (20 :: Int), "text" .= ("later" :: Text)],
                    "idempotencyKey" .= ("review-later" :: Text),
                    "version" .= (6 :: Int)
                  ]
            ]
        )
  _ <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("removeCycleRemark" :: Text),
                    "cycle" .= cycleUri,
                    "remark" .= object ["atMs" .= (10 :: Int), "text" .= ("hot" :: Text)],
                    "idempotencyKey" .= ("review-remove" :: Text),
                    "version" .= (7 :: Int)
                  ]
            ]
        )
  _ <-
    rpc $
      encode
        ( object
            [ "plan"
                .= object
                  [ "plan" .= planUri,
                    "command" .= ("finishCycle" :: Text),
                    "cycle" .= cycleUri,
                    "idempotencyKey" .= ("review-finish" :: Text),
                    "version" .= (8 :: Int)
                  ]
            ]
        )
  body <- expect app methodPost "/query" auth snapshot
  jsonEq
    ( object
        [ "version" .= (9 :: Int),
          "result"
            .= object
              [ "goals"
                  .= [ object
                         [ "goal" .= goal,
                           "title" .= ("a" :: Text),
                           "description" .= ("" :: Text),
                           "state" .= ("needsAction" :: Text)
                         ]
                     ],
                "blocks" .= ([] :: [Value]),
                "parents" .= ([] :: [Value]),
                "tracks"
                  .= [ object
                         [ "track" .= track,
                           "cycles"
                             .= [ object
                                    [ "cycle" .= cycleUri,
                                      "interval" .= interval "2026-12-08T00:00:00" "2026-12-15T00:00:00"
                                    ]
                                ]
                         ]
                     ],
                "schedule" .= ([] :: [Value]),
                "dues" .= ([] :: [Value]),
                "cycleReviews"
                  .= [ object
                         [ "cycle" .= cycleUri,
                           "outcome" .= ("Shipped" :: Text),
                           "remarks"
                             .= [ object
                                    [ "atMs" .= (20 :: Int),
                                      "text" .= ("later" :: Text)
                                    ]
                                ],
                           "finished" .= True
                         ]
                     ],
                "goalOutcomes"
                  .= [object ["goal" .= goal, "outcome" .= ("Kept" :: Text)]],
                "trackScales" .= ([] :: [Value])
              ]
        ]
    )
    body

unexpectedFieldIsRejected :: IO ()
unexpectedFieldIsRejected = withAppAndServer $ \app testServer -> do
  (token, session) <- signUpBearer testServer "ada"
  plan <- newPlan testServer session 1
  let auth = jsonHeaders <> bearerHeader token
      context = UriContext (Username "ada") (ServerName "whorlytail.test")
      planUri = renderPlanUri context plan
      goal = renderGoalUri context plan (Uid (UUID.fromWords64 0 1))
      extra note = ["note" .= (note :: Text)]
      refused path auth' body = do
        response <- expect app methodPost path auth' body
        statusCode (simpleStatus response) @?= 400
        assertBool (show (simpleBody response)) $
          "unexpected" `Text.isInfixOf` decodeUtf8Lenient (LazyByteString.toStrict (simpleBody response))
      rpc = refused "/rpc"
      query = refused "/query"
  rpc jsonHeaders (encode (object ["account" .= object (["command" .= ("signUp" :: Text), "invite" .= ("x" :: Text), "username" .= ("ada" :: Text), "password" .= ("pw" :: Text), "timeZone" .= ("Europe/Berlin" :: Text), "deliverSessionAs" .= ("token" :: Text)] <> extra "signup")]))
  rpc jsonHeaders (encode (object ["account" .= object (["command" .= ("logIn" :: Text), "username" .= ("ada" :: Text), "password" .= ("pw" :: Text), "deliverSessionAs" .= ("token" :: Text)] <> extra "login")]))
  rpc auth (encode (object ["logOut" .= object (extra "logout")]))
  rpc auth (encode (object ["plans" .= object (["command" .= ("renamePlan" :: Text), "plan" .= planUri, "name" .= ("renamed" :: Text), "idempotencyKey" .= ("rename-extra" :: Text), "version" .= (1 :: Int)] <> extra "plan")]))
  query auth (encode (object ["plans" .= object (["query" .= ("listPlans" :: Text)] <> extra "plans")]))
  rpc auth (encode (object ["profile" .= object (["command" .= ("setTimeZone" :: Text), "timeZone" .= ("Asia/Tokyo" :: Text), "idempotencyKey" .= ("zone-extra" :: Text), "version" .= (0 :: Int)] <> extra "zone")]))
  rpc auth (encode (object ["profile" .= object (["command" .= ("changePassword" :: Text), "currentPassword" .= ("pw" :: Text), "newPassword" .= ("long-enough" :: Text)] <> extra "password")]))
  query auth (encode (object ["profile" .= object (["query" .= ("account" :: Text)] <> extra "profile")]))
  rpc auth (encode (object ["plan" .= object (["plan" .= planUri, "command" .= ("setGoal" :: Text), "goal" .= goal, "title" .= ("nope" :: Text), "description" .= ("" :: Text), "idempotencyKey" .= ("goal-extra" :: Text), "version" .= (0 :: Int)] <> extra "goal")]))
  query auth (encode (object ["plan" .= object (["plan" .= planUri, "query" .= ("goals" :: Text)] <> extra "goals")]))
  goals <- expect app methodPost "/query" auth (encode (object ["plan" .= object ["plan" .= planUri, "query" .= ("goals" :: Text)]]))
  statusCode (simpleStatus goals) @?= 200
  assertBool "the refused setGoal must not be stored" $
    not ("nope" `Text.isInfixOf` decodeUtf8Lenient (LazyByteString.toStrict (simpleBody goals)))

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
  expectJson app methodPost "/query" auth profile 200 (has "version")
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
    (\_ -> advanceClock testServer (5 * day) >> expectJson app methodPost "/query" auth profile 200 (has "version"))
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

concurrentPlanQueriesDoNotBusy :: IO ()
concurrentPlanQueriesDoNotBusy = withAppAndServer $ \app testServer -> do
  (token, session) <- signUpBearer testServer "ada"
  plan <- newPlan testServer session 1
  let auth = jsonHeaders <> bearerHeader token
      context = UriContext (Username "ada") (ServerName "whorlytail.test")
      planUri = renderPlanUri context plan
      tags = ["goals", "blocks", "parents", "tracks", "schedule", "dues"] :: [Text]
      body tag = encode (object ["plan" .= object ["plan" .= planUri, "query" .= tag]])
  finished <- newEmptyMVar
  forM_ (tags <> tags) $ \tag ->
    forkIO $ do
      outcome <- try (expect app methodPost "/query" auth (body tag)) :: IO (Either SomeException SResponse)
      putMVar finished outcome
  results <- replicateM (length tags * 2) (takeMVar finished)
  forM_ results $ \case
    Left err -> assertFailure (show err)
    Right response -> do
      statusCode (simpleStatus response) @?= 200
      case decode (simpleBody response) of
        Just value -> assertBool ("unexpected body " <> show value) (has "version" value)
        Nothing -> assertFailure ("expected JSON, got " <> show (simpleBody response))

day :: NominalDiffTime
day = 86400

-- helpers -------------------------------------------------------------

withApp :: (Application -> IO a) -> IO a
withApp action = withAppAndServer (\app _ -> action app)

withAppAndServer :: (Application -> TestServer -> IO a) -> IO a
withAppAndServer action = withTestServer $ \testServer ->
  action
    ( application
        (testEnv testServer (AllowedOrigins ("https://app.whorlytail.test" :| [])))
    )
    testServer

jsonHeaders :: [Header]
jsonHeaders = [("Content-Type", "application/json")]

bearerHeader :: Text -> [Header]
bearerHeader token = [("Authorization", "Bearer " <> encodeUtf8 token)]

lazy :: ByteString -> LazyByteString.ByteString
lazy = LazyByteString.fromStrict

setGoal :: Text -> Text -> Text -> Text -> Int -> LazyByteString.ByteString
setGoal plan goal title key version =
  encode (object ["plan" .= object ["plan" .= plan, "command" .= ("setGoal" :: Text), "goal" .= goal, "title" .= title, "description" .= ("" :: Text), "idempotencyKey" .= key, "version" .= version]])

addEdge :: Text -> Text -> Text -> Text -> Int -> LazyByteString.ByteString
addEdge plan blocker blocked key version =
  encode
    ( object
        [ "plan"
            .= object
              [ "plan" .= plan,
                "command" .= ("addDependencyEdge" :: Text),
                "edge" .= object ["blocker" .= blocker, "blocked" .= blocked],
                "idempotencyKey" .= key,
                "version" .= version
              ]
        ]
    )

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

-- | The commands are in an order where each one meets the state it needs. Account
-- and security commands may be refused, but not as malformed.
requestFixturesAreAccepted :: IO ()
requestFixturesAreAccepted = withAppAndServer $ \app testServer -> do
  commands <- wireFixtures "requests.json" "CommandRequest"
  queries <- wireFixtures "requests.json" "QueryRequest"
  for_ commands (codecRoundTrips @WireCommandRequest)
  for_ queries (codecRoundTrips @WireQueryRequest)
  Set.fromList [tag | Object body <- commands, Just (Object plan) <- [KeyMap.lookup "plan" body], Just (String tag) <- [KeyMap.lookup "command" plan]]
    @?= Set.fromList (HashMap.keys (commandDecoders backlogCommandUnion))
  (token, _) <- signUpBearer testServer "alice"
  let auth = jsonHeaders <> bearerHeader token
      post path body = do
        response <- expect app methodPost path auth (encode body)
        pure (statusCode (simpleStatus response), simpleBody response)
      (logOuts, others) = partition (has "logOut") commands
      (accountCommands, working) = partition (\body -> has "account" body || security body) others
  let (deletions, kept) = partition deletesPlan working
  for_ kept $ \body -> post "/rpc" body >>= expectStatus 200 body
  for_ queries $ \body -> post "/query" body >>= expectStatus 200 body
  for_ deletions $ \body -> post "/rpc" body >>= expectStatus 200 body
  for_ accountCommands $ \body -> do
    (status, answer) <- post "/rpc" body
    assertBool (show (body, status, answer)) (status `elem` [200, 401, 403, 409, 422])
  for_ logOuts $ \body -> post "/rpc" body >>= expectStatus 200 body
  where
    deletesPlan body = case body of
      Object fields | Just (Object plans) <- KeyMap.lookup "plans" fields -> KeyMap.lookup "command" plans == Just "deletePlan"
      _ -> False
    security body = case body of
      Object fields | Just (Object profile) <- KeyMap.lookup "profile" fields -> KeyMap.lookup "command" profile /= Just "setTimeZone"
      _ -> False
    expectStatus expected body (status, answer) = assertBool (show (body, status, answer)) (status == expected)

wireFixtures :: FilePath -> Text -> IO [Value]
wireFixtures file name = do
  fixtures <- eitherDecodeFileStrict ("../wire/fixtures/" <> file) >>= either assertFailure pure
  maybe (assertFailure (file <> " has no " <> Text.unpack name)) pure (Map.lookup name (fixtures :: Map.Map Text [Value]))

-- | Each sample is sent with every one of its fields removed, given the wrong type,
-- and joined by an unknown one. The codecs let unknown fields through, so those are
-- expected to be refused whatever the codec says.
refusalsMatchTheCodecs :: IO ()
refusalsMatchTheCodecs = withAppAndServer $ \app testServer -> do
  (token, _) <- signUpBearer testServer "alice"
  let auth = jsonHeaders <> bearerHeader token
      isMalformed path body = do
        response <- expect app methodPost path auth (encode body)
        pure (maybe False (errorField "malformedRequest") (decode (simpleBody response)))
      check :: forall request. (HasCodec request) => ByteString -> Text -> IO ()
      check path name = do
        samples <- wireFixtures "requests.json" name
        refused <- wireFixtures "refused.json" name
        for_ (refused <> concatMap widened samples) $ \body ->
          isMalformed path body >>= assertBool ("accepted " <> show body)
        for_ (concatMap damaged samples) $ \body -> do
          malformed <- isMalformed path body
          assertBool (show (body, malformed)) (malformed == isLeft (parseEither (parseJSONViaCodec @request) body))
  check @WireQueryRequest "/query" "QueryRequest"
  check @WireCommandRequest "/rpc" "CommandRequest"

widened :: Value -> [Value]
widened = everyObject (\fields -> [KeyMap.insert "surprise" Null fields])

damaged :: Value -> [Value]
damaged = everyObject $ \fields ->
  concat [[KeyMap.delete key fields, KeyMap.insert key (Bool True) fields] | key <- KeyMap.keys fields]

-- | The value once for every change to one of the objects in it.
everyObject :: (Object -> [Object]) -> Value -> [Value]
everyObject change value = case value of
  Object fields ->
    map Object (change fields)
      <> [Object (KeyMap.insert key child fields) | (key, old) <- KeyMap.toList fields, child <- everyObject change old]
  Array items ->
    [ toJSON (before <> (child : after))
      | (before, old : after) <- splits (toList items),
        child <- everyObject change old
    ]
  _ -> []
  where
    splits items = zip (inits items) (tails items)

codecRoundTrips :: forall request. (HasCodec request) => Value -> IO ()
codecRoundTrips body =
  fmap (toJSONViaCodec @request) (parseEither parseJSONViaCodec body) @?= Right body
