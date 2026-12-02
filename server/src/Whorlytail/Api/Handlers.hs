{-# LANGUAGE GADTs #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Handlers
  ( Env (..),
    application,
    server,
  )
where

import Control.Monad (when)
import Control.Monad.IO.Class (liftIO)
import Control.Monad.Trans.Class (lift)
import Control.Monad.Trans.Except (except)
import Data.Aeson (Object, Value (..), eitherDecode, parseJSON, (.:))
import Data.Aeson.Key qualified as Key
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (parseEither)
import Data.Text (Text)
import Data.Text qualified as Text
import Data.Text.Encoding (decodeUtf8With)
import Data.Text.Encoding.Error (lenientDecode)
import Data.Time (UTCTime)
import Network.HTTP.Types (hCacheControl)
import Network.Wai (Application, Middleware, mapResponseHeaders)
import Servant (Context (..), Handler, Server, serveWithContext, (:<|>) (..))
import Whorlytail.Accounts.Db (AccountsDb)
import Whorlytail.Accounts.Password (PasswordHashingError (..))
import Whorlytail.Accounts.PasswordHasher (PasswordHasher)
import Whorlytail.Accounts.SessionPolicy (SessionPolicy)
import Whorlytail.Accounts.Session (Session, endSession, sessionUsername)
import Whorlytail.Accounts.Types (PlanId, Username (..), usernameIsValid)
import Whorlytail.Api.Account (AccountCommand (..), SomeAccountCommand (..), encodeSessionToken, runAccountCommand)
import Whorlytail.Api.Auth (AuthFailure (..), requireSession)
import Whorlytail.Api.BacklogCommandResult (backlogCommandOutcome)
import Whorlytail.Api.BacklogQuery (SomeBacklogQuery (..), encodeQueryResult, parseBacklogQuery, runQuery)
import Whorlytail.Api.ClientAddress (ClientKey, clientKey)
import Whorlytail.Api.Cors (cors)
import Whorlytail.Api.Errors
import Whorlytail.Api.Plans
import Whorlytail.Api.Profile
import Whorlytail.Api.RateLimit (Limiter, RateLimits (..), Verdict (..), attempt)
import Whorlytail.Api.Refusals (Refusal (..), RefusalLog, refused)
import Whorlytail.Api.Routes (Api, PostedBody (..), api)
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
server env authorization = rpc env authorization :<|> query env authorization

-- /rpc carries both session-less account commands and authenticated ones.
-- We only treat a request as an account command when the body is already a
-- JSON object whose single key is "account"; everything else requires a
-- session first, so a missing token is 401 even if the body is unusable.
rpc :: Env -> Maybe Text -> PostedBody -> Handler Value
rpc env authorization posted =
  case accountPayload posted of
    Just payload -> do
      requireJsonContentType posted
      SomeAccountCommand command <-
        either (throwApiError . MalformedRequest . Text.pack) pure (parseEither parseJSON payload)
      now <- liftIO (clock env)
      limitAccountCommand env now (callerOf posted) command
      liftIO (runAccountCommand (accountsDb env) (passwordHasher env) (sessionPolicy env) now command) >>= \case
        Left err -> hashingFailed env now err
        Right result -> accountResult command result
    Nothing -> do
      session <- authenticated env authorization
      body <- decodePostedJson posted
      (kind, payload) <- either throwApiError pure (requestKind body)
      case kind of
        "logOut" -> do
          liftIO (endSession (accountsDb env) session)
          pure (encodeAccepted ())
        "plans" -> do
          SomePlanCommand command <- decodeRequest (parsePlanCommand (uriContext env session)) payload
          planResult command <$> liftIO (runPlanCommand (accountsDb env) session command)
            >>= either throwApiError pure
        "profile" -> do
          SomeProfileCommand command <- decodeRequest (lift . parseProfileCommand) payload
          now <- liftIO (clock env)
          limitProfileCommand env now (callerOf posted) session command
          liftIO (runProfileCommand (accountsDb env) (passwordHasher env) now session command) >>= \case
            Left err -> hashingFailed env now err
            Right result -> either throwApiError pure (profileResult command result)
        "backlog" -> do
          let context = uriContext env session
          (plan, SomeBacklogCommand command) <- decodeRequest (addressed context (parseBacklogCommand . goalUris context)) payload
          result <- withPlan env session plan (`executeCommand` command)
          either (throwApiError . BacklogRefused) pure (backlogCommandOutcome (goalUris context plan) command result)
        "account" -> throwApiError (MalformedRequest "expected exactly one request kind")
        _ -> throwApiError (MalformedRequest ("unknown request kind " <> Text.pack (show kind)))

-- Every query needs a session, so auth runs before the body is inspected.
query :: Env -> Maybe Text -> PostedBody -> Handler Value
query env authorization posted = do
  session <- authenticated env authorization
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
  LogIn name@(Username spelled) _ -> do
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

authenticated :: Env -> Maybe Text -> Handler Session
authenticated env authorization = do
  now <- liftIO (clock env)
  liftIO (requireSession (accountsDb env) (sessionPolicy env) now authorization) >>= \case
    Left ExpiredSession -> throwApiError SessionExpired
    Left _ -> throwApiError MissingOrInvalidSession
    Right session -> pure session

accountResult :: AccountCommand r -> r -> Handler Value
accountResult command = case command of
  SignUp {} -> either (throwApiError . SignUpRefused) (pure . encodeSessionToken)
  LogIn {} -> either (throwApiError . LogInRefused) (pure . encodeSessionToken)

planResult :: PlanCommand r -> r -> Either ApiError Value
planResult command = case command of
  CreatePlan {} -> either (Left . CreatePlanRefused) (Right . encodeAccepted)
  RenamePlan {} -> either (Left . RenamePlanRefused) (Right . encodeAccepted)
  SetPlanTimeZone {} -> either (Left . SetPlanTimeZoneRefused) (Right . encodeAccepted)
  ClearPlanTimeZone {} -> either (Left . ClearPlanTimeZoneRefused) (Right . encodeAccepted)

profileResult :: ProfileCommand r -> r -> Either ApiError Value
profileResult command = case command of
  SetTimeZone {} -> either (Left . SetAccountTimeZoneRefused) (Right . encodeAccepted)
  ChangePassword {} -> either (Left . ChangePasswordRefused) (Right . encodeSessionToken)

withPlan :: Env -> Session -> PlanId -> (PlanDb -> IO (Either LoadError a)) -> Handler a
withPlan env session plan action =
  liftIO (Tenant.withPlanDb (accountsDb env) (tenantsDir env) session plan action) >>= \case
    Left (Tenant.PlanNotFound _) -> throwApiError (PlanNotFound (renderPlanUri (uriContext env session) plan))
    Left (Tenant.PlanMigrationFailed err) -> respondInternal err
    Right (Left err) -> respondInternal err
    Right (Right value) -> pure value
