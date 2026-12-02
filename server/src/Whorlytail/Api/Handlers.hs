{-# LANGUAGE GADTs #-}

module Whorlytail.Api.Handlers
  ( Env (..),
    server,
  )
where

import Control.Monad.IO.Class (liftIO)
import Data.Aeson (Value)
import Data.Text (Text)
import Servant (Handler, Server, err401, err500, err501, throwError, (:<|>) (..))
import Whorlytail.Accounts.Db (AccountsDb)
import Whorlytail.Accounts.Session (Session, endSession)
import Whorlytail.Api.Account (SomeAccountCommand (..), encodeAccountResult, runAccountCommand)
import Whorlytail.Api.Auth (requireSession)
import Whorlytail.Api.Command (SomeCommand (..), applyCommand, encodeCommandResult)
import Whorlytail.Api.Json (encodeAccepted)
import Whorlytail.Api.Query (SomeQuery (..), encodeQueryResult, runQuery)
import Whorlytail.Api.Routes (Api, RpcRequest (..))
import Whorlytail.Tenant.Db (TenantDb, TenantOpenError, withTenantDb)
import Whorlytail.Tenant.PlanStore (PlanStoreError (..), loadPlan, modifyPlan)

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
  PlanRpc (SomeCommand command) -> do
    session <- authenticated env authorization
    withTenant env session $ \tenant ->
      fmap (encodeCommandResult command) <$> modifyPlan tenant (applyCommand command)

query :: Env -> Maybe Text -> SomeQuery -> Handler Value
query env authorization (SomeQuery planQuery) = do
  session <- authenticated env authorization
  withTenant env session $ \tenant ->
    fmap (encodeQueryResult planQuery . runQuery planQuery) <$> loadPlan tenant

authenticated :: Env -> Maybe Text -> Handler Session
authenticated env authorization =
  liftIO (requireSession (accountsDb env) authorization)
    >>= either (const (throwError err401)) pure

withTenant :: Env -> Session -> (TenantDb -> IO (Either PlanStoreError Value)) -> Handler Value
withTenant env session action =
  liftIO (withTenantDb (tenantsDir env) session action) >>= either tenantOpenFailed (either planStoreFailed pure)

tenantOpenFailed :: TenantOpenError -> Handler a
tenantOpenFailed _ = throwError err500

planStoreFailed :: PlanStoreError -> Handler a
planStoreFailed NotYetImplemented = throwError err501
