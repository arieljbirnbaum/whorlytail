{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Auth
  ( AuthFailure (..),
    requireSession,
  )
where

import Data.Text (Text)
import Data.Text qualified as Text
import Data.Time (UTCTime)
import Whorlytail.Accounts.Db (AccountsDb)
import Whorlytail.Accounts.Session (Session, SessionFailure (..), authenticate)
import Whorlytail.Accounts.SessionPolicy (SessionPolicy)
import Whorlytail.Accounts.Types (SessionToken (..))

data AuthFailure
  = MissingAuthorization
  | MalformedAuthorization
  | UnknownSession
  | ExpiredSession
  deriving (Eq, Show)

requireSession :: AccountsDb -> SessionPolicy -> UTCTime -> Maybe Text -> IO (Either AuthFailure Session)
requireSession db policy now authorization = case authorization >>= Text.stripPrefix "Bearer " of
  Nothing -> pure (Left (maybe MissingAuthorization (const MalformedAuthorization) authorization))
  Just token -> either (Left . authFailure) Right <$> authenticate db policy now (SessionToken token)
  where
    authFailure SessionUnknown = UnknownSession
    authFailure SessionExpired = ExpiredSession
