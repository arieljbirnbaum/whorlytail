{-# LANGUAGE GADTs #-}

module Whorlytail.Api.Handlers
  ( Env (..),
    server,
  )
where

import Control.Monad.IO.Class (liftIO)
import Data.Aeson (Value)
import Data.Text (Text)
import Servant (Handler, Server, err401, err500, throwError, (:<|>) (..))
import Whorlytail.Accounts.Db (AccountsDb)
import Whorlytail.Accounts.Session (Session, endSession)
import Whorlytail.Api.Account (SomeAccountCommand (..), encodeAccountResult, runAccountCommand)
import Whorlytail.Api.Auth (requireSession)
import Whorlytail.Api.BacklogCommandResult (encodeBacklogCommandResult)
import Whorlytail.BacklogCommand (SomeBacklogCommand (..))
import Whorlytail.Json (encodeAccepted)
import Whorlytail.Api.BacklogQuery (SomeBacklogQuery (..), encodeQueryResult, runQuery)
import Whorlytail.Api.Routes (Api, RpcRequest (..))
import Whorlytail.Tenant.Db (TenantDb, TenantOpenError, withTenantDb)
import Whorlytail.Tenant.BacklogStore (LoadError, LoadedBacklog (..), executeCommand, loadBacklog)

data Env = Env
  { accountsDb :: AccountsDb,
    tenantsDir :: FilePath
  }

server :: Env -> Server Api
server env authorization = rpc env authorization :<|> query env authorization

rpc :: Env -> Maybe Text -> RpcRequest -> Handler Value
rpc env authorization request = case request of
  AccountRpc (SomeAccountCommand command) ->
    liftIO (runAccountCommand (accountsDb env) command)
      >>= either (const (throwError err500)) (pure . encodeAccountResult command)
  LogOutRpc -> do
    session <- authenticated env authorization
    liftIO (endSession (accountsDb env) session)
    pure (encodeAccepted ())
  PlanRpc (SomeBacklogCommand command) -> do
    session <- authenticated env authorization
    withTenant env session $ \tenant ->
      fmap (encodeBacklogCommandResult command) <$> executeCommand tenant command

query :: Env -> Maybe Text -> SomeBacklogQuery -> Handler Value
query env authorization (SomeBacklogQuery backlogQuery) = do
  session <- authenticated env authorization
  withTenant env session $ \tenant ->
    fmap (encodeQueryResult backlogQuery . runQuery backlogQuery . loadedBacklog) <$> loadBacklog tenant

authenticated :: Env -> Maybe Text -> Handler Session
authenticated env authorization =
  liftIO (requireSession (accountsDb env) authorization)
    >>= either (const (throwError err401)) pure

withTenant :: Env -> Session -> (TenantDb -> IO (Either LoadError Value)) -> Handler Value
withTenant env session action =
  liftIO (withTenantDb (tenantsDir env) session action) >>= either tenantOpenFailed (either backlogLogCorrupt pure)

tenantOpenFailed :: TenantOpenError -> Handler a
tenantOpenFailed _ = throwError err500

backlogLogCorrupt :: LoadError -> Handler a
backlogLogCorrupt _ = throwError err500
