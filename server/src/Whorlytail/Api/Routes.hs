{-# LANGUAGE DataKinds #-}

module Whorlytail.Api.Routes
  ( Api,
    api,
  )
where

import Data.Aeson (Value)
import Data.Proxy (Proxy (..))
import Data.Text (Text)
import Servant.API (Header', JSON, Optional, Post, ReqBody, Strict, (:<|>), (:>))

-- Request bodies stay untyped here because decoding them needs the session's URI context
type Api =
  Header' '[Optional, Strict] "Authorization" Text
    :> ( "rpc" :> ReqBody '[JSON] Value :> Post '[JSON] Value
           :<|> "query" :> ReqBody '[JSON] Value :> Post '[JSON] Value
       )

api :: Proxy Api
api = Proxy
