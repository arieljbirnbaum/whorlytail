{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.ErrorsSpec (tests) where

import Data.Aeson (Value (Null))
import Data.ByteString qualified as ByteString
import Data.ByteString.Lazy qualified as LazyByteString
import Data.IORef (newIORef, atomicModifyIORef', readIORef)
import Network.HTTP.Types (statusCode)
import Network.Wai (Request, defaultRequest, setRequestBodyChunks)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertFailure, testCase, (@?=))
import Whorlytail.Accounts.Types
import Whorlytail.Api.Errors
  ( ApiError (..),
    BoundedBody (..),
    RateLimitScope (..),
    httpStatus,
    maxRequestBodyBytes,
    readRequestBodyBounded,
  )
import Whorlytail.Api.Uri (UriRejection (..))

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Api.Errors"
    [ testCase "httpStatus is total and matches the agreed classes" $
        map (statusCode . httpStatus) everyError @?= map expectedStatus everyError,
      testCase "readRequestBodyBounded accepts within the ceiling, preserves chunk order, and stops early" boundedBodyReader
    ]

boundedBodyReader :: IO ()
boundedBodyReader = do
  let ceilingBytes = 64
      atCeiling = ByteString.replicate ceilingBytes 97
      over = ByteString.replicate (ceilingBytes + 1) 98
  accepted <- withBodyChunks [atCeiling] (readRequestBodyBounded ceilingBytes)
  accepted @?= BodyWithinLimit (LazyByteString.fromStrict atCeiling)
  ordered <- withBodyChunks ["ab", "cd"] (readRequestBodyBounded ceilingBytes)
  ordered @?= BodyWithinLimit "abcd"
  refused <- withBodyChunks [over] (readRequestBodyBounded ceilingBytes)
  refused @?= BodyTooLarge
  refusedAcrossChunks <-
    withBodyChunks
      [ByteString.replicate ceilingBytes 97, ByteString.singleton 99]
      (readRequestBodyBounded ceilingBytes)
  refusedAcrossChunks @?= BodyTooLarge
  leftover <- newIORef [over, "should-not-be-read"]
  let next = atomicModifyIORef' leftover $ \remaining ->
        case remaining of
          [] -> ([], ByteString.empty)
          chunk : rest -> (rest, chunk)
  earlyStop <- readRequestBodyBounded ceilingBytes (setRequestBodyChunks next defaultRequest)
  earlyStop @?= BodyTooLarge
  unread <- readIORef leftover
  unread @?= ["should-not-be-read"]
  atLimit <- withBodyChunks [ByteString.replicate maxRequestBodyBytes 120] (readRequestBodyBounded maxRequestBodyBytes)
  case atLimit of
    BodyWithinLimit body -> LazyByteString.length body @?= fromIntegral maxRequestBodyBytes
    BodyTooLarge -> assertFailure "expected the maxRequestBodyBytes body to be accepted"

withBodyChunks :: [ByteString.ByteString] -> (Request -> IO a) -> IO a
withBodyChunks chunks action = do
  ref <- newIORef chunks
  let next = atomicModifyIORef' ref $ \remaining ->
        case remaining of
          [] -> ([], ByteString.empty)
          chunk : rest -> (rest, chunk)
  action (setRequestBodyChunks next defaultRequest)

-- A value of every constructor. Adding a constructor forces this list to be updated.
everyError :: [ApiError]
everyError =
  [ MalformedRequest "x",
    BadUri (MalformedUri "x"),
    SignUpRefused UsernameInvalid,
    SignUpRefused TimeZoneInvalid,
    SetAccountTimeZoneRefused AccountTimeZoneInvalid,
    SetPlanTimeZoneRefused PlanTimeZoneInvalid,
    SetPlanTimeZoneRefused PlanTimeZoneUnknownPlan,
    ClearPlanTimeZoneRefused ClearPlanTimeZoneUnknownPlan,
    SetPlanAccentRefused PlanAccentUnknownPlan,
    ClearPlanAccentRefused ClearPlanAccentUnknownPlan,
    DeletePlanRefused DeletePlanUnknownPlan,
    UnsupportedMediaType Nothing,
    PayloadTooLarge,
    PathNotFound "/x",
    PlanNotFound "x",
    RenamePlanRefused UnknownPlan,
    MethodNotAllowed "GET",
    NotAcceptable,
    MissingOrInvalidSession,
    OriginNotAllowed,
    SessionExpired,
    RateLimited RateLimitClient 30,
    ServerBusy,
    ChangePasswordRefused CurrentPasswordWrong,
    ChangePasswordRefused (NewPasswordRejected PasswordTooShort),
    RequestEmailChangeRefused (EmailAddressRejected EmailMalformed),
    RequestEmailChangeRefused EmailAddressTaken,
    VerifyEmailRefused EmailTokenInvalid,
    CompletePasswordResetRefused ResetTokenInvalid,
    CompletePasswordResetRefused (ResetPasswordRejected PasswordTooShort),
    SignUpRefused (SignUpPasswordRejected PasswordTooLong),
    LogInRefused InvalidCredentials,
    CreatePlanRefused PlanIdTaken,
    SignUpRefused UsernameTaken,
    SignUpRefused InviteInvalid,
    BacklogRefused Null,
    VersionMismatch 1,
    RefusedAt 1 (BacklogRefused Null),
    Internal
  ]

-- Locked copy of the status mapping: a change to httpStatus must change this too.
expectedStatus :: ApiError -> Int
expectedStatus = \case
  MalformedRequest _ -> 400
  BadUri _ -> 400
  SignUpRefused UsernameInvalid -> 400
  SignUpRefused TimeZoneInvalid -> 400
  SetAccountTimeZoneRefused AccountTimeZoneInvalid -> 400
  SetPlanTimeZoneRefused PlanTimeZoneInvalid -> 400
  SetPlanTimeZoneRefused PlanTimeZoneUnknownPlan -> 404
  ClearPlanTimeZoneRefused ClearPlanTimeZoneUnknownPlan -> 404
  SetPlanAccentRefused PlanAccentUnknownPlan -> 404
  ClearPlanAccentRefused ClearPlanAccentUnknownPlan -> 404
  DeletePlanRefused DeletePlanUnknownPlan -> 404
  UnsupportedMediaType _ -> 415
  PayloadTooLarge -> 413
  PathNotFound _ -> 404
  PlanNotFound _ -> 404
  RenamePlanRefused UnknownPlan -> 404
  MethodNotAllowed _ -> 405
  NotAcceptable -> 406
  MissingOrInvalidSession -> 401
  OriginNotAllowed -> 403
  SessionExpired -> 401
  RateLimited _ _ -> 429
  ServerBusy -> 503
  ChangePasswordRefused CurrentPasswordWrong -> 422
  ChangePasswordRefused (NewPasswordRejected _) -> 422
  RequestEmailChangeRefused (EmailAddressRejected _) -> 422
  RequestEmailChangeRefused EmailAddressTaken -> 409
  VerifyEmailRefused EmailTokenInvalid -> 422
  CompletePasswordResetRefused ResetTokenInvalid -> 422
  CompletePasswordResetRefused (ResetPasswordRejected _) -> 422
  SignUpRefused (SignUpPasswordRejected _) -> 422
  LogInRefused InvalidCredentials -> 401
  CreatePlanRefused PlanIdTaken -> 409
  SignUpRefused UsernameTaken -> 409
  SignUpRefused InviteInvalid -> 422
  BacklogRefused _ -> 422
  VersionMismatch _ -> 412
  RefusedAt _ err -> expectedStatus err
  Internal -> 500
