{-# LANGUAGE GADTs #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Handlers
  ( Env (..),
    server,
  )
where

import Control.Monad.IO.Class (liftIO)
import Control.Monad.Trans.Class (lift)
import Control.Monad.Trans.Except (except)
import Data.Aeson (Object, Value (..), encode, object, parseJSON, (.:), (.=))
import Data.Aeson.Key qualified as Key
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (parseEither)
import Data.Text (Text)
import Servant (Handler, Server, ServerError (..), err400, err401, err404, err500, throwError, (:<|>) (..))
import Whorlytail.Accounts.Db (AccountsDb)
import Whorlytail.Accounts.Session (Session, endSession, sessionUsername)
import Whorlytail.Accounts.Types (PlanId)
import Whorlytail.Api.Account (SomeAccountCommand (..), encodeAccountResult, runAccountCommand)
import Whorlytail.Api.Auth (requireSession)
import Whorlytail.Api.BacklogCommandResult (encodeBacklogCommandResult)
import Whorlytail.Api.BacklogQuery (SomeBacklogQuery (..), encodeQueryResult, parseBacklogQuery, runQuery)
import Whorlytail.Api.Plans
import Whorlytail.Api.Routes (Api)
import Whorlytail.Api.Uri (UriContext (..), UriRejection, encodeUriRejection, goalUris, parsePlanUri, renderPlanUri)
import Whorlytail.BacklogCommand (SomeBacklogCommand (..), parseBacklogCommand)
import Whorlytail.Config (ServerName)
import Whorlytail.Json (DecodeError (..), IdParser, decodeWith, encodeAccepted)
import Whorlytail.Tenant.BacklogStore (LoadError, LoadedBacklog (..), executeCommand, loadBacklog)
import Whorlytail.Tenant.Db (PlanDb, PlanOpenError (..), withPlanDb)

data Env = Env
  { accountsDb :: AccountsDb,
    tenantsDir :: FilePath,
    serverName :: ServerName
  }

data RequestError
  = MalformedRequest String
  | BadUri UriRejection
  | PlanNotFoundAt Text

server :: Env -> Server Api
server env authorization = rpc env authorization :<|> query env authorization

rpc :: Env -> Maybe Text -> Value -> Handler Value
rpc env authorization body = do
  (kind, payload) <- either requestFailed pure (requestKind body)
  case kind of
    "account" -> do
      SomeAccountCommand command <- either (requestFailed . MalformedRequest) pure (parseEither parseJSON payload)
      liftIO (runAccountCommand (accountsDb env) command)
        >>= either (const (throwError err500)) (pure . encodeAccountResult command)
    "logOut" -> do
      session <- authenticated env authorization
      liftIO (endSession (accountsDb env) session)
      pure (encodeAccepted ())
    "plans" -> do
      session <- authenticated env authorization
      SomePlanCommand command <- decodeRequest (parsePlanCommand (uriContext env session)) payload
      encodePlanCommandResult command <$> liftIO (runPlanCommand (accountsDb env) session command)
    "backlog" -> do
      session <- authenticated env authorization
      let context = uriContext env session
      (plan, SomeBacklogCommand command) <- decodeRequest (addressed context (parseBacklogCommand . goalUris context)) payload
      withPlan env session plan $ \planDb ->
        fmap (encodeBacklogCommandResult (goalUris context plan) command) <$> executeCommand planDb command
    _ -> requestFailed (MalformedRequest ("unknown request kind " <> show kind))

query :: Env -> Maybe Text -> Value -> Handler Value
query env authorization body = do
  (kind, payload) <- either requestFailed pure (requestKind body)
  session <- authenticated env authorization
  let context = uriContext env session
  case kind of
    "plans" -> do
      SomePlanQuery planQuery <- decodeRequest (lift . parsePlanQuery) payload
      encodePlanQueryResult context planQuery <$> liftIO (runPlanQuery (accountsDb env) session planQuery)
    "backlog" -> do
      (plan, SomeBacklogQuery backlogQuery) <- decodeRequest (addressed context (const (lift . parseBacklogQuery))) payload
      withPlan env session plan $ \planDb ->
        fmap (encodeQueryResult (goalUris context plan) backlogQuery . runQuery backlogQuery . loadedBacklog) <$> loadBacklog planDb
    _ -> requestFailed (MalformedRequest ("unknown query kind " <> show kind))

-- A request body is an object with exactly one key naming its kind
requestKind :: Value -> Either RequestError (Text, Value)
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
  Object fields -> either (requestFailed . fromDecodeError) pure (decodeWith parser fields)
  _ -> requestFailed (MalformedRequest "expected an object")
  where
    fromDecodeError (MalformedJson message) = MalformedRequest message
    fromDecodeError (BadId rejection) = BadUri rejection

uriContext :: Env -> Session -> UriContext
uriContext env session = UriContext (sessionUsername session) (serverName env)

authenticated :: Env -> Maybe Text -> Handler Session
authenticated env authorization =
  liftIO (requireSession (accountsDb env) authorization)
    >>= either (const (throwError err401)) pure

withPlan :: Env -> Session -> PlanId -> (PlanDb -> IO (Either LoadError Value)) -> Handler Value
withPlan env session plan action =
  liftIO (withPlanDb (accountsDb env) (tenantsDir env) session plan action) >>= \case
    Left (PlanNotFound _) -> requestFailed (PlanNotFoundAt (renderPlanUri (uriContext env session) plan))
    Left (PlanMigrationFailed _) -> throwError err500
    Right (Left _) -> throwError err500
    Right (Right value) -> pure value

requestFailed :: RequestError -> Handler a
requestFailed err = throwError (status {errBody = encode (object ["error" .= detail]), errHeaders = [("Content-Type", "application/json")]})
  where
    (status, detail) = case err of
      MalformedRequest message -> (err400, object ["malformedRequest" .= message])
      BadUri rejection -> (err400, object ["uri" .= encodeUriRejection rejection])
      PlanNotFoundAt uri -> (err404, object ["planNotFound" .= uri])
