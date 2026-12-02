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
import Data.Aeson (Object, Value (..), eitherDecode, parseJSON, (.:))
import Data.Aeson.Key qualified as Key
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (parseEither)
import Data.Text (Text)
import Data.Text qualified as Text
import Data.Text.Encoding (decodeASCII, decodeUtf8With)
import Data.Text.Encoding.Error (lenientDecode)
import Data.Time (UTCTime)
import Network.HTTP.Types (hCacheControl)
import Network.Wai (Application, Middleware, mapResponseHeaders)
import Servant (Context (..), Handler, Server, addHeader, noHeader, serveWithContext, (:<|>) (..))
import Whorlytail.Accounts.Db (AccountsDb)
import Whorlytail.Accounts.Password (PasswordHashingError (..))
import Whorlytail.Accounts.PasswordHasher (PasswordHasher)
import Whorlytail.Accounts.SessionPolicy (SessionPolicy (..))
import Whorlytail.Accounts.Session (Session, endSession, sessionUsername)
import Whorlytail.Accounts.Types (PlanId, SessionToken, Username (..), usernameIsValid)
import Whorlytail.Api.Account (AccountCommand (..), SessionDelivery (..), SomeAccountCommand (..), encodeSessionToken, runAccountCommand)
import Whorlytail.Api.Auth (AuthFailure (..), Channel (..), Presented (..), presented, sessionFor)
import Whorlytail.Api.BacklogCommandResult (backlogCommandOutcome)
import Whorlytail.Api.BacklogQuery (SomeBacklogQuery (..), encodeQueryResult, parseBacklogQuery, runQuery)
import Whorlytail.Api.ClientAddress (ClientKey, clientKey)
import Whorlytail.Api.Cors (cors, isAllowedOrigin)
import Whorlytail.Api.Errors
import Whorlytail.Api.Plans
import Whorlytail.Api.Profile
import Whorlytail.Api.RateLimit (Limiter, RateLimits (..), Verdict (..), attempt)
import Whorlytail.Api.Refusals (Refusal (..), RefusalLog, refused)
import Whorlytail.Api.Routes (Api, PostedBody (..), Replied, api)
import Whorlytail.Api.SessionCookie (clearedSessionCookie, newSessionCookie)
import Whorlytail.Api.Uri (UriContext (..), UriRejection, goalUris, parsePlanUri, renderPlanUri)
import Whorlytail.BacklogCommand (SomeBacklogCommand (..), parseBacklogCommand)
import Whorlytail.Config (AllowedOrigin, ServerName)
import Whorlytail.Json (DecodeError (..), IdParser, decodeWith, encodeAccepted)
import Whorlytail.Tenant.BacklogStore (LoadError, LoadedBacklog (..), executeCommand, loadBacklog)
import Whorlytail.Tenant.Db qualified as Tenant
import Whorlytail.Tenant.Db (PlanDb)

data Env = Env
  { accountsDb :: AccountsDb,
    tenantsDir :: FilePath,
    serverName :: ServerName,
    allowedOrigin :: AllowedOrigin,
    sessionPolicy :: SessionPolicy,
    passwordHasher :: PasswordHasher,
    rateLimits :: RateLimits,
    refusals :: RefusalLog,
    -- Every use of the time goes through here so tests can set it
    clock :: IO UTCTime
  }

application :: Env -> Application
application env =
  noStore $
    cors (allowedOrigin env) $
      httpErrors (serveWithContext api (errorFormatters :. EmptyContext) (server env))

-- Responses carry session tokens and private data, so no cache may keep them (OWASP Session Management)
noStore :: Middleware
noStore app request respond =
  app request (respond . mapResponseHeaders ((hCacheControl, "no-store") :))

server :: Env -> Server Api
server env authorization cookie = rpc env authorization cookie :<|> query env authorization cookie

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
        either (throwApiError . MalformedRequest . Text.pack) pure (parseEither parseJSON payload)
      -- Before anything is spent or checked: a session set as a cookie is only for the site's own pages
      when (deliveryOf command == AsCookie) (requireAllowedOrigin env posted)
      now <- liftIO (clock env)
      limitAccountCommand env now (callerOf posted) command
      liftIO (runAccountCommand (accountsDb env) (passwordHasher env) (sessionPolicy env) now command) >>= \case
        Left err -> hashingFailed env now err
        Right result -> accountResult env command result
    Nothing -> do
      (session, channel) <- authenticated env posted authorization cookie
      body <- decodePostedJson posted
      (kind, payload) <- either throwApiError pure (requestKind body)
      case kind of
        "logOut" -> do
          liftIO (endSession (accountsDb env) session)
          pure $ case channel of
            ByBearer -> noHeader (encodeAccepted ())
            ByCookie -> addHeader (cookieText clearedSessionCookie) (encodeAccepted ())
        "plans" -> fmap noHeader $ do
          SomePlanCommand command <- decodeRequest (parsePlanCommand (uriContext env session)) payload
          planResult command <$> liftIO (runPlanCommand (accountsDb env) session command)
            >>= either throwApiError pure
        "profile" -> do
          SomeProfileCommand command <- decodeRequest (lift . parseProfileCommand) payload
          now <- liftIO (clock env)
          limitProfileCommand env now (callerOf posted) session command
          liftIO (runProfileCommand (accountsDb env) (passwordHasher env) now session command) >>= \case
            Left err -> hashingFailed env now err
            Right result -> either throwApiError (reply env channel) (profileResult command result)
        "backlog" -> fmap noHeader $ do
          let context = uriContext env session
          (plan, SomeBacklogCommand command) <- decodeRequest (addressed context (parseBacklogCommand . goalUris context)) payload
          result <- withPlan env session plan (`executeCommand` command)
          either (throwApiError . BacklogRefused) pure (backlogCommandOutcome (goalUris context plan) command result)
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
      SomePlanQuery planQuery <- decodeRequest (lift . parsePlanQuery) payload
      encodePlanQueryResult context planQuery <$> liftIO (runPlanQuery (accountsDb env) session planQuery)
    "profile" -> do
      SomeProfileQuery profileQuery <- decodeRequest (lift . parseProfileQuery) payload
      pure (encodeProfileQueryResult profileQuery (runProfileQuery session profileQuery))
    "backlog" -> do
      (plan, SomeBacklogQuery backlogQuery) <- decodeRequest (addressed context (const (lift . parseBacklogQuery))) payload
      withPlan env session plan $ \planDb ->
        fmap (encodeQueryResult (goalUris context plan) backlogQuery . runQuery backlogQuery . loadedBacklog) <$> loadBacklog planDb
    _ -> throwApiError (MalformedRequest ("unknown query kind " <> Text.pack (show kind)))

callerOf :: PostedBody -> ClientKey
callerOf posted = clientKey (postedPeer posted) (postedClaimedAddress posted)

-- Guessing passwords and invite codes is what the limits are for. The client's limit comes
-- first, so a client that is over it spends nothing of the name's.
limitAccountCommand :: Env -> UTCTime -> ClientKey -> AccountCommand r -> Handler ()
limitAccountCommand env now client command = case command of
  SignUp {} -> limitWith env now SignUpPerClientLimit (signUpPerClient (rateLimits env)) client
  LogIn name@(Username spelled) _ _ -> do
    limitWith env now LogInPerClientLimit (logInPerClient (rateLimits env)) client
    -- Only names that can exist are counted, so the limiter cannot be filled with arbitrary text
    when (usernameIsValid spelled) (limitWith env now LogInPerUsernameLimit (logInPerUsername (rateLimits env)) name)

limitProfileCommand :: Env -> UTCTime -> ClientKey -> Session -> ProfileCommand r -> Handler ()
limitProfileCommand env now client session command = case command of
  ChangePassword {} -> do
    limitWith env now ChangePasswordPerClientLimit (changePasswordPerClient (rateLimits env)) client
    limitWith env now ChangePasswordPerAccountLimit (changePasswordPerAccount (rateLimits env)) (sessionUsername session)
  SetTimeZone {} -> pure ()

limitWith :: (Ord key) => Env -> UTCTime -> Refusal -> Limiter key -> key -> Handler ()
limitWith env now refusal limiter key =
  liftIO (attempt limiter now key) >>= \case
    Allowed -> pure ()
    TryAgainIn seconds -> do
      liftIO (refused (refusals env) now refusal)
      throwApiError (RateLimited seconds)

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
  unless (isAllowedOrigin (allowedOrigin env) (postedOrigin posted)) (throwApiError OriginNotAllowed)

deliveryOf :: AccountCommand r -> SessionDelivery
deliveryOf command = case command of
  SignUp _ _ _ _ delivery -> delivery
  LogIn _ _ delivery -> delivery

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

planResult :: PlanCommand r -> r -> Either ApiError Value
planResult command = case command of
  CreatePlan {} -> either (Left . CreatePlanRefused) (Right . encodeAccepted)
  RenamePlan {} -> either (Left . RenamePlanRefused) (Right . encodeAccepted)
  SetPlanTimeZone {} -> either (Left . SetPlanTimeZoneRefused) (Right . encodeAccepted)
  ClearPlanTimeZone {} -> either (Left . ClearPlanTimeZoneRefused) (Right . encodeAccepted)

profileResult :: ProfileCommand r -> r -> Either ApiError ProfileReply
profileResult command = case command of
  SetTimeZone {} -> either (Left . SetAccountTimeZoneRefused) (Right . Answer . encodeAccepted)
  ChangePassword {} -> either (Left . ChangePasswordRefused) (Right . NewSession)

withPlan :: Env -> Session -> PlanId -> (PlanDb -> IO (Either LoadError a)) -> Handler a
withPlan env session plan action =
  liftIO (Tenant.withPlanDb (accountsDb env) (tenantsDir env) session plan action) >>= \case
    Left (Tenant.PlanNotFound _) -> throwApiError (PlanNotFound (renderPlanUri (uriContext env session) plan))
    Left (Tenant.PlanMigrationFailed err) -> respondInternal err
    Right (Left err) -> respondInternal err
    Right (Right value) -> pure value
