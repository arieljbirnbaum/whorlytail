{-# LANGUAGE GADTs #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Handlers
  ( Env (..),
    application,
    server,
  )
where

import Control.Monad (unless, when)
import Control.Monad.IO.Class (liftIO)
import Control.Monad.Trans.Class (lift)
import Control.Monad.Trans.Except (except)
import Data.ByteString (ByteString)
import Data.Aeson (Object, Value (..), eitherDecode, (.:))
import Data.Aeson.Key qualified as Key
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (parseEither)
import Data.Int (Int64)
import Data.Text (Text)
import Data.Text qualified as Text
import Data.Text.Encoding (decodeASCII, decodeUtf8With)
import Data.Text.Encoding.Error (lenientDecode)
import Data.Time (UTCTime)
import Network.HTTP.Types (hCacheControl)
import Network.Wai (Application, Middleware, mapResponseHeaders)
import Servant (Context (..), Handler, NoContent (..), Server, addHeader, noHeader, serveWithContext, (:<|>) (..))
import Whorlytail.Accounts.Db (AccountsDb, WorkingResult (..), commitWorkingCommand, readAccount)
import Whorlytail.Accounts.Password (PasswordHashingError (..))
import Whorlytail.Accounts.PasswordHasher (PasswordHasher)
import Whorlytail.Accounts.SessionPolicy (SessionPolicy (..))
import Whorlytail.Accounts.Session (Session, endSession, sessionAccount, sessionUsername)
import Whorlytail.Accounts.Types (PlanId, SessionToken, Username (..), usernameIsValid)
import Whorlytail.Api.Account
  ( AccountCommand (..),
    SessionDelivery (..),
    SomeAccountCommand (..),
    encodeAccountResult,
    encodeSessionToken,
    parseSomeAccountCommand,
    runAccountCommand,
  )
import Whorlytail.Api.Auth (AuthFailure (..), Channel (..), Presented (..), presented, sessionFor)
import Whorlytail.Api.BacklogCommandResult (backlogCommandOutcome)
import Whorlytail.Api.BacklogQuery (SomeBacklogQuery (..), answerQuery, parseBacklogQuery, runQuery)
import Whorlytail.Api.ClientAddress (Client (..), clientOf)
import Whorlytail.Api.Conditional (acceptedAt, keyText, parseRequestedVersion, parseWrite, readResponse, workingDataFields)
import Whorlytail.Api.Cors (cors, isAllowedOrigin)
import Whorlytail.Api.Errors
import Whorlytail.Api.Plans
import Whorlytail.Api.Profile
import Whorlytail.Api.RateLimit (Limiter, RateLimits (..), Verdict (..), attempt, refund, reset)
import Whorlytail.Api.Refusals (Refusal (..), RefusalLog, notedClaim, refused)
import Whorlytail.Api.Routes (Api, PostedBody (..), Replied, api)
import Whorlytail.Api.SessionCookie (clearedSessionCookie, newSessionCookie)
import Whorlytail.Api.Uri (UriContext (..), UriRejection, parsePlanUri, planUris, renderPlanUri)
import Whorlytail.BacklogCommand (BacklogCommand, SomeBacklogCommand (..), parseBacklogCommand)
import Whorlytail.Config (AllowedOrigins, MailFileSettings, ServerName)
import Whorlytail.Json (DecodeError (..), IdParser, decodeWith, encodeAccepted, unexpectedFields)
import Whorlytail.Mail (MailIdentity, Mailer)
import Whorlytail.Tenant.BacklogStore (LoadError, LoadedPlan (..), StoredCommand (..), executeCommand, loadPlan)
import Whorlytail.Tenant.Db qualified as Tenant
import Whorlytail.Tenant.Db (PlanDb)

data Env = Env
  { accountsDb :: AccountsDb,
    tenantsDir :: FilePath,
    serverName :: ServerName,
    allowedOrigins :: AllowedOrigins,
    sessionPolicy :: SessionPolicy,
    passwordHasher :: PasswordHasher,
    rateLimits :: RateLimits,
    refusals :: RefusalLog,
    mailer :: Mailer,
    mailIdentity :: MailIdentity,
    mailSettings :: MailFileSettings,
    -- Every use of the time goes through here so tests can set it
    clock :: IO UTCTime
  }

application :: Env -> Application
application env =
  noStore $
    cors (allowedOrigins env) $
      httpErrors (serveWithContext api (errorFormatters :. EmptyContext) (server env))

-- Responses carry session tokens and private data, so no cache may keep them (OWASP Session Management)
noStore :: Middleware
noStore app request respond =
  app request (respond . mapResponseHeaders ((hCacheControl, "no-store") :))

server :: Env -> Server Api
server env = protocol :<|> pure NoContent
  where
    protocol authorization cookie = rpc env authorization cookie :<|> query env authorization cookie

-- /rpc carries both session-less account commands and authenticated ones.
-- We only treat a request as an account command when the body is already a
-- JSON object whose single key is "account"; everything else requires a
-- session first, so a missing token is 401 even if the body is unusable.
rpc :: Env -> Maybe Text -> Maybe Text -> PostedBody -> Handler Replied
rpc env authorization cookie posted =
  case accountPayload posted of
    Just payload -> do
      requireJsonContentType posted
      SomeAccountCommand command <-
        either (throwApiError . MalformedRequest . Text.pack) pure (parseEither parseSomeAccountCommand payload)

      -- Before anything is spent or checked: a session set as a cookie is only for the site's own pages
      when (deliveryOf command == AsCookie) (requireAllowedOrigin env posted)
      now <- liftIO (clock env)
      let caller = callerOf posted
      limitAccountCommand env now caller command
      liftIO
        ( runAccountCommand
            (accountsDb env)
            (passwordHasher env)
            (sessionPolicy env)
            (mailer env)
            (mailIdentity env)
            (mailSettings env)
            now
            command
        )
        >>= \case
          Left err -> hashingFailed env now err
          Right result -> do
            liftIO (settleLoginLimits env now caller command result)
            accountResult env command result
    Nothing -> do
      (session, channel) <- authenticated env posted authorization cookie
      body <- decodePostedJson posted
      (kind, payload) <- either throwApiError pure (requestKind body)
      case kind of
        "logOut" -> do
          emptyObject payload
          liftIO (endSession (accountsDb env) session)
          pure $ case channel of
            ByBearer -> noHeader (encodeAccepted ())
            ByCookie -> addHeader (cookieText clearedSessionCookie) (encodeAccepted ())
        "plans" -> fmap noHeader $ do
          let context = uriContext env session
          SomePlanCommand command <- decodeRequest (parsePlanCommand context) payload
          (key, expected) <- decodeRequest (lift . parseWrite) payload
          let owner = sessionAccount session
              mutate conn = runPlanOn conn owner command
          liftIO
            ( case command of
                DeletePlan plan -> Tenant.commitPlanDeletion (accountsDb env) (tenantsDir env) owner plan (keyText key) expected mutate
                _ -> commitWorkingCommand (accountsDb env) owner (keyText key) expected mutate
            )
            >>= finishWorking
        "profile" -> do
          SomeProfileCommand command <- decodeRequest (lift . parseProfileCommand) payload
          case command of
            SetTimeZone requested -> fmap noHeader $ do
              (key, expected) <- decodeRequest (lift . parseWrite) payload
              liftIO (commitWorkingCommand (accountsDb env) (sessionAccount session) (keyText key) expected (\conn -> applyAccountTimeZone conn (sessionAccount session) requested))
                >>= finishWorking
            ChangePassword {} -> do
              now <- liftIO (clock env)
              limitProfileCommand env now (callerOf posted) session command
              liftIO
                ( runProfileCommand
                    (accountsDb env)
                    (passwordHasher env)
                    (mailer env)
                    (mailIdentity env)
                    (mailSettings env)
                    now
                    session
                    command
                )
                >>= \case
                  Left err -> hashingFailed env now err
                  Right result -> either throwApiError (reply env channel) (profileResult command result)
            RequestEmailChange {} -> do
              now <- liftIO (clock env)
              limitProfileCommand env now (callerOf posted) session command
              liftIO
                ( runProfileCommand
                    (accountsDb env)
                    (passwordHasher env)
                    (mailer env)
                    (mailIdentity env)
                    (mailSettings env)
                    now
                    session
                    command
                )
                >>= \case
                  Left err -> hashingFailed env now err
                  Right result -> either throwApiError (reply env channel) (profileResult command result)
        "plan" -> fmap noHeader $ do
          let context = uriContext env session
          (plan, (SomeBacklogCommand command, (key, expected))) <-
            decodeRequest (addressed context (\plan fields -> (,) <$> parseBacklogCommand (planUris context plan) (["plan"] <> workingDataFields) fields <*> lift (parseWrite fields))) payload
          stored <- withPlan env session plan (\planDb -> executeCommand planDb (keyText key) expected command)
          case stored of
            StoredRepeated version -> pure (acceptedAt version)
            StoredStale version -> throwApiError (VersionMismatch version)
            StoredApplied result version -> finishPlan context plan command version result
            StoredRefused result version -> finishPlan context plan command version result
        "account" -> throwApiError (MalformedRequest "expected exactly one request kind")
        _ -> throwApiError (MalformedRequest ("unknown request kind " <> Text.pack (show kind)))

-- Every query needs a session, so auth runs before the body is inspected.
query :: Env -> Maybe Text -> Maybe Text -> PostedBody -> Handler Value
query env authorization cookie posted = do
  (session, _) <- authenticated env posted authorization cookie
  body <- decodePostedJson posted
  (kind, payload) <- either throwApiError pure (requestKind body)
  let context = uriContext env session
  case kind of
    "plans" -> do
      (SomePlanQuery planQuery, requested) <- decodeRequest (\fields -> lift ((,) <$> parsePlanQuery fields <*> parseRequestedVersion fields)) payload
      (revision, plans) <- liftIO (runPlanQuery (accountsDb env) session planQuery)
      pure (readResponse requested revision (planListings context planQuery plans))
    "profile" -> do
      (SomeProfileQuery profileQuery, requested) <- decodeRequest (\fields -> lift ((,) <$> parseProfileQuery fields <*> parseRequestedVersion fields)) payload
      account <- liftIO (readAccount (accountsDb env) (sessionAccount session))
      case account of
        Nothing -> respondInternal ("missing account" :: Text)
        Just (name, zone, email, revision) ->
          pure (readResponse requested revision (wireProfile profileQuery (profileFacts profileQuery name zone email)))
    "plan" -> do
      (plan, (SomeBacklogQuery backlogQuery, requested)) <-
        decodeRequest (addressed context (\_ fields -> (,) <$> lift (parseBacklogQuery fields) <*> lift (parseRequestedVersion fields))) payload
      loaded <- withPlan env session plan loadPlan
      pure (answerQuery (planUris context plan) requested (loadedVersion loaded) backlogQuery (runQuery backlogQuery (loadedPlan loaded)))
    _ -> throwApiError (MalformedRequest ("unknown query kind " <> Text.pack (show kind)))

callerOf :: PostedBody -> Client
callerOf posted = clientOf (postedPeer posted) (postedClaimedAddress posted)

-- Guessing passwords and invite codes is what the limits are for. The client's limit comes
-- first, so a client that is over it spends nothing of the name's. Only failed log-ins keep
-- their tokens; a success refunds the client and clears the username (see settleLoginLimits).
limitAccountCommand :: Env -> UTCTime -> Client -> AccountCommand r -> Handler ()
limitAccountCommand env now caller command = case command of
  SignUp {} -> do
    noteCallerClaim env now caller
    limitWith env now SignUpPerClientLimit RateLimitClient (signUpPerClient (rateLimits env)) (clientKeyOf caller)
  LogIn name@(Username spelled) _ _ -> do
    noteCallerClaim env now caller
    limitWith env now LogInPerClientLimit RateLimitClient (logInPerClient (rateLimits env)) (clientKeyOf caller)
    -- Only names that can exist are counted, so the limiter cannot be filled with arbitrary text
    when (usernameIsValid spelled) (limitWith env now LogInPerUsernameLimit RateLimitUsername (logInPerUsername (rateLimits env)) name)
  RequestPasswordReset name@(Username spelled) -> do
    noteCallerClaim env now caller
    limitWith env now RequestPasswordResetPerClientLimit RateLimitClient (requestPasswordResetPerClient (rateLimits env)) (clientKeyOf caller)
    when (usernameIsValid spelled) (limitWith env now RequestPasswordResetPerUsernameLimit RateLimitUsername (requestPasswordResetPerUsername (rateLimits env)) name)
  CompletePasswordReset {} -> do
    noteCallerClaim env now caller
    limitWith env now CompletePasswordResetPerClientLimit RateLimitClient (completePasswordResetPerClient (rateLimits env)) (clientKeyOf caller)
  VerifyEmail {} -> do
    noteCallerClaim env now caller
    limitWith env now VerifyEmailPerClientLimit RateLimitClient (verifyEmailPerClient (rateLimits env)) (clientKeyOf caller)

limitProfileCommand :: Env -> UTCTime -> Client -> Session -> ProfileCommand r -> Handler ()
limitProfileCommand env now caller session command = case command of
  ChangePassword {} -> do
    noteCallerClaim env now caller
    limitWith env now ChangePasswordPerClientLimit RateLimitClient (changePasswordPerClient (rateLimits env)) (clientKeyOf caller)
    limitWith env now ChangePasswordPerAccountLimit RateLimitAccount (changePasswordPerAccount (rateLimits env)) (sessionUsername session)
  RequestEmailChange {} -> do
    noteCallerClaim env now caller
    limitWith env now RequestEmailChangePerClientLimit RateLimitClient (requestEmailChangePerClient (rateLimits env)) (clientKeyOf caller)
    limitWith env now RequestEmailChangePerAccountLimit RateLimitAccount (requestEmailChangePerAccount (rateLimits env)) (sessionUsername session)
  SetTimeZone {} -> pure ()

limitWith :: (Ord key) => Env -> UTCTime -> Refusal -> RateLimitScope -> Limiter key -> key -> Handler ()
limitWith env now refusal scope limiter key =
  liftIO (attempt limiter now key) >>= \case
    Allowed -> pure ()
    TryAgainIn seconds -> do
      liftIO (refused (refusals env) now refusal)
      throwApiError (RateLimited scope seconds)

noteCallerClaim :: Env -> UTCTime -> Client -> Handler ()
noteCallerClaim env now caller = liftIO (notedClaim (refusals env) now (claimDisposition caller))

-- A successful log-in does not count as a guess: put the client's token back, and clear every
-- prior failure against that username. The per-client bucket is never reset wholesale — that
-- would let one valid account wipe failed guesses at other names from the same network.
settleLoginLimits :: Env -> UTCTime -> Client -> AccountCommand r -> r -> IO ()
settleLoginLimits env now caller command result = case command of
  LogIn name@(Username spelled) _ _ -> case result of
    Right _ -> do
      refund (logInPerClient (rateLimits env)) now (clientKeyOf caller)
      when (usernameIsValid spelled) (reset (logInPerUsername (rateLimits env)) name)
    Left _ -> pure ()
  SignUp {} -> pure ()
  RequestPasswordReset {} -> pure ()
  CompletePasswordReset {} -> pure ()
  VerifyEmail {} -> pure ()

hashingFailed :: Env -> UTCTime -> PasswordHashingError -> Handler a
hashingFailed env now HashingBusy = do
  liftIO (refused (refusals env) now HashingSaturated)
  throwApiError ServerBusy
hashingFailed _ _ err = respondInternal err

accountPayload :: PostedBody -> Maybe Value
accountPayload posted =
  case eitherDecode (postedBytes posted) of
    Right (Object fields) -> case KeyMap.toList fields of
      [("account", payload)] -> Just payload
      _ -> Nothing
    _ -> Nothing

requireJsonContentType :: PostedBody -> Handler ()
requireJsonContentType posted
  | isJsonContentType (postedContentType posted) = pure ()
  | otherwise = throwApiError (UnsupportedMediaType (mediaType posted))

decodePostedJson :: PostedBody -> Handler Value
decodePostedJson posted = do
  requireJsonContentType posted
  either (throwApiError . MalformedRequest . Text.pack) pure (eitherDecode (postedBytes posted))

mediaType :: PostedBody -> Maybe Text
mediaType = fmap (decodeUtf8With lenientDecode) . postedContentType

-- A request body is an object with exactly one key naming its kind
requestKind :: Value -> Either ApiError (Text, Value)
requestKind (Object fields) = case KeyMap.toList fields of
  [(kind, payload)] -> Right (Key.toText kind, payload)
  _ -> Left (MalformedRequest "expected exactly one request kind")
requestKind _ = Left (MalformedRequest "expected an object")

addressed :: UriContext -> (PlanId -> Object -> IdParser UriRejection a) -> Object -> IdParser UriRejection (PlanId, a)
addressed context parseBody fields = do
  plan <- lift (fields .: "plan") >>= except . parsePlanUri context
  (,) plan <$> parseBody plan fields

decodeRequest :: (Object -> IdParser UriRejection a) -> Value -> Handler a
decodeRequest parser payload = case payload of
  Object fields -> either (throwApiError . fromDecodeError) pure (decodeWith parser fields)
  _ -> throwApiError (MalformedRequest "expected an object")
  where
    fromDecodeError (MalformedJson message) = MalformedRequest (Text.pack message)
    fromDecodeError (BadId rejection) = BadUri rejection

uriContext :: Env -> Session -> UriContext
uriContext env session = UriContext (sessionUsername session) (serverName env)

-- The session of a request, and how it was presented. A session in the cookie, which a browser sends
-- by itself, is only accepted from the site's own origin, and that is checked before the session is
-- looked at. The Authorization header, which only the client's own code can add, needs no such check.
authenticated :: Env -> PostedBody -> Maybe Text -> Maybe Text -> Handler (Session, Channel)
authenticated env posted authorization cookie = case presented authorization cookie of
  Left _ -> throwApiError MissingOrInvalidSession
  Right (Presented token channel) -> do
    when (channel == ByCookie) (requireAllowedOrigin env posted)
    now <- liftIO (clock env)
    liftIO (sessionFor (accountsDb env) (sessionPolicy env) now token) >>= \case
      Left ExpiredSession -> throwApiError SessionExpired
      Left _ -> throwApiError MissingOrInvalidSession
      Right session -> pure (session, channel)

-- The Origin header must be exactly the site's; a request without one is refused
requireAllowedOrigin :: Env -> PostedBody -> Handler ()
requireAllowedOrigin env posted =
  unless (isAllowedOrigin (allowedOrigins env) (postedOrigin posted)) (throwApiError OriginNotAllowed)

deliveryOf :: AccountCommand r -> SessionDelivery
deliveryOf command = case command of
  SignUp _ _ _ _ delivery -> delivery
  LogIn _ _ delivery -> delivery
  -- Cookie delivery only applies to commands that start a session
  RequestPasswordReset {} -> AsToken
  CompletePasswordReset {} -> AsToken
  VerifyEmail {} -> AsToken

cookieText :: ByteString -> Text
cookieText = decodeASCII

-- A new session, in the way the client asked for or, for a client that is already signed in, the way it signed in
deliver :: Env -> SessionDelivery -> SessionToken -> Replied
deliver _ AsToken token = noHeader (encodeSessionToken token)
deliver env AsCookie token =
  addHeader (cookieText (newSessionCookie (absoluteLifetime (sessionPolicy env)) token)) (encodeAccepted ())

-- What a profile command answers with
data ProfileReply
  = Answer Value
  | -- The caller's new session, after a password change
    NewSession SessionToken

reply :: Env -> Channel -> ProfileReply -> Handler Replied
reply env channel profileReply = pure $ case (profileReply, channel) of
  (Answer value, _) -> noHeader value
  (NewSession token, ByBearer) -> deliver env AsToken token
  (NewSession token, ByCookie) -> deliver env AsCookie token

accountResult :: Env -> AccountCommand r -> r -> Handler Replied
accountResult env command result = case command of
  SignUp _ _ _ _ delivery -> either (throwApiError . SignUpRefused) (pure . deliver env delivery) result
  LogIn _ _ delivery -> either (throwApiError . LogInRefused) (pure . deliver env delivery) result
  RequestPasswordReset {} -> pure (noHeader (encodeAccountResult command result))
  CompletePasswordReset {} -> either (throwApiError . CompletePasswordResetRefused) (const (pure (noHeader (encodeAccepted ())))) result
  VerifyEmail {} -> either (throwApiError . VerifyEmailRefused) (const (pure (noHeader (encodeAccepted ())))) result

finishWorking :: WorkingResult ApiError -> Handler Value
finishWorking result = case result of
  WorkingDone version -> pure (acceptedAt version)
  WorkingRepeat version -> pure (acceptedAt version)
  WorkingStale version -> throwApiError (VersionMismatch version)
  WorkingRejected err version -> throwApiError (RefusedAt version err)

finishPlan :: UriContext -> PlanId -> BacklogCommand r -> Int64 -> r -> Handler Value
finishPlan context plan command version result =
  case backlogCommandOutcome (planUris context plan) command result of
    Left rejection -> throwApiError (RefusedAt version (BacklogRefused rejection))
    Right _ -> pure (acceptedAt version)

emptyObject :: Value -> Handler ()
emptyObject (Object fields) =
  either (throwApiError . MalformedRequest . Text.pack) pure (parseEither (unexpectedFields []) fields)
emptyObject _ = throwApiError (MalformedRequest "expected an object")

profileResult :: ProfileCommand r -> r -> Either ApiError ProfileReply
profileResult command = case command of
  SetTimeZone {} -> either (Left . SetAccountTimeZoneRefused) (Right . Answer . encodeAccepted)
  ChangePassword {} -> either (Left . ChangePasswordRefused) (Right . NewSession)
  RequestEmailChange {} -> either (Left . RequestEmailChangeRefused) (Right . Answer . encodeAccepted)

withPlan :: Env -> Session -> PlanId -> (PlanDb -> IO (Either LoadError a)) -> Handler a
withPlan env session plan action =
  liftIO (Tenant.withPlanDb (accountsDb env) (tenantsDir env) session plan action) >>= \case
    Left (Tenant.PlanNotFound _) -> throwApiError (PlanNotFound (renderPlanUri (uriContext env session) plan))
    Left (Tenant.PlanMigrationFailed err) -> respondInternal err
    Right (Left err) -> respondInternal err
    Right (Right value) -> pure value
