{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Server
  ( runCommandLine,
    runServer,
    issueInvite,
  )
where

import Data.Text.IO qualified as Text
import Network.Wai.Handler.Warp (defaultSettings, runSettings, setHost, setPort)
import Servant (serve)
import System.Exit (die)
import Whorlytail.Accounts.Db (insertInvite, openAccountsDb)
import Whorlytail.Accounts.Invite (inviteCodeHash, newInviteCode)
import Whorlytail.Accounts.Types (InviteCode (..))
import Whorlytail.Api.Handlers (Env (..), server)
import Whorlytail.Api.Routes (api)
import Whorlytail.Config (Config, loadConfig)
import Whorlytail.Config qualified as Config

runCommandLine :: [String] -> IO ()
runCommandLine args = do
  loaded <- loadConfig
  case (loaded, args) of
    (Left err, _) -> die ("whorlytail-server: " <> show err)
    (Right config, ["serve"]) -> runServer config
    (Right config, ["issue-invite"]) -> issueInvite config >>= \(InviteCode code) -> Text.putStrLn code
    (Right _, _) -> die "usage: whorlytail-server (serve | issue-invite)"

runServer :: Config -> IO ()
runServer config = do
  db <- openAccountsDb (Config.accountsDbPath config)
  let env = Env {accountsDb = db, tenantsDir = Config.tenantsDir config, serverName = Config.serverName config}
      settings = setHost "127.0.0.1" (setPort (Config.port config) defaultSettings)
  runSettings settings (serve api (server env))

issueInvite :: Config -> IO InviteCode
issueInvite config = do
  db <- openAccountsDb (Config.accountsDbPath config)
  code <- newInviteCode
  insertInvite db (inviteCodeHash code)
  pure code
