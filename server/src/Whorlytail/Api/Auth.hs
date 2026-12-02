{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Auth
  ( AuthFailure (..),
    requireSession,
  )
where

import Data.Text (Text)
import Data.Text qualified as Text
import Whorlytail.Accounts.Db (AccountsDb)
import Whorlytail.Accounts.Session (Session, authenticate)
import Whorlytail.Accounts.Types (SessionToken (..))

data AuthFailure
  = MissingAuthorization
  | MalformedAuthorization
  | UnknownSession
  deriving (Eq, Show)

requireSession :: AccountsDb -> Maybe Text -> IO (Either AuthFailure Session)
requireSession db authorization = case authorization >>= Text.stripPrefix "Bearer " of
  Nothing -> pure (Left (maybe MissingAuthorization (const MalformedAuthorization) authorization))
  Just token -> maybe (Left UnknownSession) Right <$> authenticate db (SessionToken token)
