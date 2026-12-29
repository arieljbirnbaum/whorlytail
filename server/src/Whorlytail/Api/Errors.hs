{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Errors
  ( ApiError (..),
    RateLimitScope (..),
    BoundedBody (..),
    maxRequestBodyBytes,
    readRequestBodyBounded,
    httpStatus,
    extraHeaders,
    responseBody,
    toServerError,
    throwApiError,
    respondInternal,
    logInternal,
    apiErrorResponse,
    errorFormatters,
    httpErrors,
    isJsonContentType,
  )
where

import Control.Monad.IO.Class (liftIO)
import Data.Aeson (Value (..), encode, object, toJSON, (.=))
import Data.Aeson.KeyMap qualified as KeyMap
import Data.ByteString (ByteString)
import Data.ByteString.Lazy qualified as LazyByteString
import Data.Int (Int64)
import Data.ByteString qualified as ByteString
import Data.ByteString.Char8 qualified as Char8
import Data.Char (toLower)
import Data.Text (Text)
import Data.Text qualified as Text
import Data.Text.Encoding (decodeUtf8With)
import Data.Text.Encoding.Error (lenientDecode)
import Network.HTTP.Types
  ( Header,
    Status (..),
    badRequest400,
    forbidden403,
    serviceUnavailable503,
    tooManyRequests429,
    conflict409,
    hContentType,
    internalServerError500,
    methodNotAllowed405,
    notAcceptable406,
    notFound404,
    preconditionFailed412,
    requestEntityTooLarge413,
    statusCode,
    unauthorized401,
    unprocessableEntity422,
    unsupportedMediaType415,
  )
import Network.Wai
  ( Middleware,
    Request,
    RequestBodyLength (..),
    getRequestBodyChunk,
    rawPathInfo,
    requestBodyLength,
    requestMethod,
    responseHeaders,
    responseLBS,
    responseStatus,
  )
import Network.Wai.Internal (Response)
import Servant (Handler, ServerError (..), throwError)
import Servant.Server (ErrorFormatter, ErrorFormatters (..), NotFoundErrorFormatter, defaultErrorFormatters)
import System.IO (hPutStrLn, stderr)
import Whorlytail.Accounts.Types
import Whorlytail.Api.RejectionName
import Whorlytail.Api.Uri (UriRejection (..))
import Whorlytail.Wire.Accepted (encodeWireRejected)
import Whorlytail.Wire.Error
  ( WireEmptyObject (..),
    WireErrorDetail (..),
    WirePayloadTooLarge (..),
    WireRateLimited (..),
    WireRetryAfter (..),
    WireUriDetail (..),
    WireVersionMismatch (..),
    encodeWireError,
    encodeWireRejectedAt,
  )
import Whorlytail.Wire.Rejection (encodeRejectionName)

-- Which rate limit turned the request away. Matches the target of the limiter that fired
-- (client address, username tried, or signed-in account), so a 429 can be diagnosed.
data RateLimitScope
  = RateLimitClient
  | RateLimitUsername
  | RateLimitAccount
  deriving (Eq, Show)

-- Semantic errors of the HTTP API. httpStatus is total over this type (and over
-- the rejection types it wraps), so a new case has to pick a status.
data ApiError
  = MalformedRequest Text
  | BadUri UriRejection
  | UnsupportedMediaType (Maybe Text)
  | PayloadTooLarge
  | PathNotFound Text
  | PlanNotFound Text
  | MethodNotAllowed Text
  | NotAcceptable
  | MissingOrInvalidSession
  | -- A request that relies on the browser's cookies came from somewhere else than the site
    OriginNotAllowed
  | -- Which limit fired, and whole seconds until that key may try again
    RateLimited RateLimitScope Int
  | ServerBusy
  | SessionExpired
  | Internal
  | SignUpRefused SignUpRejection
  | LogInRefused LogInRejection
  | CreatePlanRefused CreatePlanRejection
  | RenamePlanRefused RenamePlanRejection
  | ChangePasswordRefused ChangePasswordRejection
  | RequestEmailChangeRefused RequestEmailChangeRejection
  | VerifyEmailRefused VerifyEmailRejection
  | CompletePasswordResetRefused CompletePasswordResetRejection
  | SetAccountTimeZoneRefused SetAccountTimeZoneRejection
  | SetPlanTimeZoneRefused SetPlanTimeZoneRejection
  | ClearPlanTimeZoneRefused ClearPlanTimeZoneRejection
  | SetPlanAccentRefused SetPlanAccentRejection
  | ClearPlanAccentRefused ClearPlanAccentRejection
  | DeletePlanRefused DeletePlanRejection
  | BacklogRefused Value
  | -- The client's version is not the current one. The number is the current version.
    VersionMismatch Int64
  | -- A domain refusal of a working-data command, carrying the version that did not move
    RefusedAt Int64 ApiError
  deriving (Eq, Show)

-- Commands and queries are small JSON. Bodies larger than this are refused before parsing.
maxRequestBodyBytes :: Int
maxRequestBodyBytes = 1_048_576

-- Result of reading a request body up to a fixed ceiling.
data BoundedBody
  = BodyWithinLimit LazyByteString.ByteString
  | BodyTooLarge
  deriving (Eq, Show)

-- Reads the request body in chunks up to the ceiling. On BodyTooLarge the
-- overflowing chunk is discarded and no further chunks are read.
readRequestBodyBounded :: Int -> Request -> IO BoundedBody
readRequestBodyBounded maxBytes request = go 0 []
  where
    go total chunks = do
      chunk <- getRequestBodyChunk request
      if ByteString.null chunk
        then pure (BodyWithinLimit (LazyByteString.fromChunks (reverse chunks)))
        else do
          let total' = total + ByteString.length chunk
          if total' > maxBytes
            then pure BodyTooLarge
            else go total' (chunk : chunks)

httpStatus :: ApiError -> Status
httpStatus err = case err of
  MalformedRequest _ -> badRequest400
  BadUri _ -> badRequest400
  SignUpRefused UsernameInvalid -> badRequest400
  SignUpRefused TimeZoneInvalid -> badRequest400
  SignUpRefused (SignUpPasswordRejected _) -> unprocessableEntity422
  SetAccountTimeZoneRefused AccountTimeZoneInvalid -> badRequest400
  SetPlanTimeZoneRefused PlanTimeZoneInvalid -> badRequest400
  SetPlanTimeZoneRefused PlanTimeZoneUnknownPlan -> notFound404
  ClearPlanTimeZoneRefused ClearPlanTimeZoneUnknownPlan -> notFound404
  SetPlanAccentRefused PlanAccentUnknownPlan -> notFound404
  ClearPlanAccentRefused ClearPlanAccentUnknownPlan -> notFound404
  DeletePlanRefused DeletePlanUnknownPlan -> notFound404
  UnsupportedMediaType _ -> unsupportedMediaType415
  PayloadTooLarge -> requestEntityTooLarge413
  PathNotFound _ -> notFound404
  PlanNotFound _ -> notFound404
  RenamePlanRefused UnknownPlan -> notFound404
  MethodNotAllowed _ -> methodNotAllowed405
  NotAcceptable -> notAcceptable406
  MissingOrInvalidSession -> unauthorized401
  OriginNotAllowed -> forbidden403
  RateLimited _ _ -> tooManyRequests429
  ServerBusy -> serviceUnavailable503
  SessionExpired -> unauthorized401
  ChangePasswordRefused CurrentPasswordWrong -> unprocessableEntity422
  ChangePasswordRefused (NewPasswordRejected _) -> unprocessableEntity422
  RequestEmailChangeRefused (EmailAddressRejected _) -> unprocessableEntity422
  RequestEmailChangeRefused EmailAddressTaken -> conflict409
  VerifyEmailRefused EmailTokenInvalid -> unprocessableEntity422
  CompletePasswordResetRefused ResetTokenInvalid -> unprocessableEntity422
  CompletePasswordResetRefused (ResetPasswordRejected _) -> unprocessableEntity422
  LogInRefused InvalidCredentials -> unauthorized401
  CreatePlanRefused PlanIdTaken -> conflict409
  SignUpRefused UsernameTaken -> conflict409
  SignUpRefused InviteInvalid -> unprocessableEntity422
  BacklogRefused _ -> unprocessableEntity422
  VersionMismatch _ -> preconditionFailed412
  RefusedAt _ inner -> httpStatus inner
  Internal -> internalServerError500

responseBody :: ApiError -> Value
responseBody err = case err of
  MalformedRequest message -> wrapped (WireMalformedRequest message)
  BadUri rejection -> wrapped (WireUriRejection (toWireUri rejection))
  UnsupportedMediaType media -> wrapped (WireUnsupportedMediaType media)
  PayloadTooLarge ->
    wrapped (WirePayloadTooLargeDetail (WirePayloadTooLarge maxRequestBodyBytes))
  PathNotFound path -> wrapped (WireNotFound path)
  PlanNotFound uri -> wrapped (WirePlanNotFound uri)
  MethodNotAllowed method -> wrapped (WireMethodNotAllowed method)
  NotAcceptable -> wrapped (WireNotAcceptable WireEmptyObject)
  MissingOrInvalidSession -> wrapped (WireUnauthorized WireEmptyObject)
  OriginNotAllowed -> wrapped (WireOriginNotAllowed WireEmptyObject)
  RateLimited scope seconds ->
    wrapped
      ( WireRateLimitedDetail
          WireRateLimited
            { wireRateLimitedRetryAfterSeconds = seconds,
              wireRateLimitedScope = rateLimitScopeName scope
            }
      )
  ServerBusy ->
    wrapped (WireServerBusy (WireRetryAfter busyRetryAfterSeconds))
  SessionExpired -> wrapped (WireSessionExpired WireEmptyObject)
  ChangePasswordRefused rejection -> rejected (changePasswordRejectionName rejection)
  RequestEmailChangeRefused rejection -> rejected (requestEmailChangeRejectionName rejection)
  VerifyEmailRefused rejection -> rejected (verifyEmailRejectionName rejection)
  CompletePasswordResetRefused rejection -> rejected (completePasswordResetRejectionName rejection)
  SignUpRefused rejection -> rejected (signUpRejectionName rejection)
  Internal -> wrapped (WireInternal WireEmptyObject)
  SetAccountTimeZoneRefused rejection -> rejected (setAccountTimeZoneRejectionName rejection)
  SetPlanTimeZoneRefused rejection -> rejected (setPlanTimeZoneRejectionName rejection)
  ClearPlanTimeZoneRefused rejection -> rejected (clearPlanTimeZoneRejectionName rejection)
  SetPlanAccentRefused rejection -> rejected (setPlanAccentRejectionName rejection)
  ClearPlanAccentRefused rejection -> rejected (clearPlanAccentRejectionName rejection)
  DeletePlanRefused rejection -> rejected (deletePlanRejectionName rejection)
  LogInRefused rejection -> rejected (logInRejectionName rejection)
  CreatePlanRefused rejection -> rejected (createPlanRejectionName rejection)
  RenamePlanRefused rejection -> rejected (renamePlanRejectionName rejection)
  BacklogRefused rejection -> encodeWireRejected rejection
  VersionMismatch version ->
    wrapped (WireVersionMismatchDetail (WireVersionMismatch version))
  RefusedAt version inner -> addVersion version (responseBody inner)
  where
    wrapped = encodeWireError
    rejected = encodeWireRejected . encodeRejectionName
    toWireUri = \case
      MalformedUri uri -> WireMalformedUri uri
      ForeignServer uri -> WireForeignServer uri
      ForeignUser uri -> WireForeignUser uri
      OtherPlan uri -> WireOtherPlan uri

addVersion :: Int64 -> Value -> Value
addVersion version (Object fields) =
  case KeyMap.lookup "rejected" fields of
    Just rejection -> encodeWireRejectedAt rejection version
    Nothing -> Object (KeyMap.insert "version" (toJSON version) fields)
addVersion version value = object ["version" .= version, "result" .= value]

rateLimitScopeName :: RateLimitScope -> Text
rateLimitScopeName RateLimitClient = "client"
rateLimitScopeName RateLimitUsername = "username"
rateLimitScopeName RateLimitAccount = "account"

-- A refused request that can be repeated later says when
extraHeaders :: ApiError -> [Header]
extraHeaders err = case err of
  RateLimited _ seconds -> [retryAfter seconds]
  ServerBusy -> [retryAfter busyRetryAfterSeconds]
  RefusedAt _ inner -> extraHeaders inner
  _ -> []
  where
    retryAfter seconds = ("Retry-After", Char8.pack (show seconds))

-- Hashing slots free up in well under a second
busyRetryAfterSeconds :: Int
busyRetryAfterSeconds = 1

toServerError :: ApiError -> ServerError
toServerError err =
  ServerError
    { errHTTPCode = statusCode (httpStatus err),
      errReasonPhrase = Char8.unpack (statusMessage (httpStatus err)),
      errBody = encode (responseBody err),
      errHeaders = (hContentType, "application/json") : extraHeaders err
    }

throwApiError :: ApiError -> Handler a
throwApiError = throwError . toServerError

-- Log the detail to stderr (journald, under systemd) and hide it from the client.
respondInternal :: (Show a) => a -> Handler b
respondInternal detail = liftIO (logInternal detail) >> throwApiError Internal

logInternal :: (Show a) => a -> IO ()
logInternal detail = hPutStrLn stderr ("whorlytail-server: " <> show detail)

apiErrorResponse :: ApiError -> Response
apiErrorResponse err = responseLBS (httpStatus err) ((hContentType, "application/json") : extraHeaders err) (encode (responseBody err))

errorFormatters :: ErrorFormatters
errorFormatters =
  defaultErrorFormatters
    { bodyParserErrorFormatter = parseFormatter,
      urlParseErrorFormatter = parseFormatter,
      headerParseErrorFormatter = parseFormatter,
      notFoundErrorFormatter = notFoundFormatter
    }

parseFormatter :: ErrorFormatter
parseFormatter _ _ message = toServerError (MalformedRequest (Text.pack message))

notFoundFormatter :: NotFoundErrorFormatter
notFoundFormatter request = toServerError (PathNotFound (pathOf request))

isJsonContentType :: Maybe ByteString -> Bool
isJsonContentType = maybe False $ \header ->
  Char8.map toLower (Char8.strip (Char8.takeWhile (/= ';') header)) == "application/json"

-- Rewrites leftover plain-text 4xx/5xx (method not allowed, Warp defaults, ...)
-- and refuses a declared Content-Length above the body ceiling before Servant runs.
-- Chunked and unknown-length bodies are capped only when RawBody reads them; every
-- POST route must use RawBody (or an equivalent bound) so that ceiling still applies.
-- Formatters already emit JSON for parse and 404.
httpErrors :: Middleware
httpErrors = rewritePlainErrors . refuseDeclaredOversizedBody maxRequestBodyBytes

rewritePlainErrors :: Middleware
rewritePlainErrors app request respond =
  app request $ \response ->
    if statusCode (responseStatus response) >= 400 && not (jsonResponse response)
      then respond (apiErrorResponse (fromPlainStatus request (responseStatus response)))
      else respond response

jsonResponse :: Response -> Bool
jsonResponse response = any jsonType [value | (name, value) <- responseHeaders response, name == hContentType]
  where
    jsonType value = "application/json" `ByteString.isPrefixOf` value

fromPlainStatus :: Request -> Status -> ApiError
fromPlainStatus request status
  | statusCode status == 404 = PathNotFound (pathOf request)
  | statusCode status == 405 = MethodNotAllowed (decodeUtf8With lenientDecode (requestMethod request))
  | statusCode status == 406 = NotAcceptable
  | statusCode status == 413 = PayloadTooLarge
  | statusCode status == 415 = UnsupportedMediaType Nothing
  | statusCode status >= 500 = Internal
  | otherwise = MalformedRequest "malformed request"

pathOf :: Request -> Text
pathOf request = decodeUtf8With lenientDecode (rawPathInfo request)

refuseDeclaredOversizedBody :: Int -> Middleware
refuseDeclaredOversizedBody maxBytes app request respond =
  case requestBodyLength request of
    KnownLength size | size > fromIntegral maxBytes -> respond (apiErrorResponse PayloadTooLarge)
    _ -> app request respond
