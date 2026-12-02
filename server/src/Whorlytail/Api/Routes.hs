{-# LANGUAGE DataKinds #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Routes
  ( Api,
    RpcRequest (..),
    api,
  )
where

import Data.Aeson (FromJSON (..), Value, withObject, (.:?))
import Data.Proxy (Proxy (..))
import Data.Text (Text)
import Servant.API (Header', JSON, Optional, Post, ReqBody, Strict, (:<|>), (:>))
import Whorlytail.Api.Account (SomeAccountCommand)
import Whorlytail.BacklogCommand (SomeBacklogCommand)
import Whorlytail.Api.BacklogQuery (SomeBacklogQuery)

type Api =
  Header' '[Optional, Strict] "Authorization" Text
    :> ( "rpc" :> ReqBody '[JSON] RpcRequest :> Post '[JSON] Value
           :<|> "query" :> ReqBody '[JSON] SomeBacklogQuery :> Post '[JSON] Value
       )

api :: Proxy Api
api = Proxy

data RpcRequest
  = PlanRpc SomeBacklogCommand
  | AccountRpc SomeAccountCommand
  | LogOutRpc

instance FromJSON RpcRequest where
  parseJSON = withObject "RpcRequest" $ \fields -> do
    backlog <- fields .:? "backlog"
    account <- fields .:? "account"
    logOut <- fields .:? "logOut"
    case (backlog, account, logOut :: Maybe Value) of
      (Just command, Nothing, Nothing) -> PlanRpc <$> parseJSON command
      (Nothing, Just command, Nothing) -> AccountRpc <$> parseJSON command
      (Nothing, Nothing, Just _) -> pure LogOutRpc
      _ -> fail "expected exactly one of backlog, account, logOut"
