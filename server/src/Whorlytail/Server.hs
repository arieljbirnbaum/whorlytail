{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Server
  ( runCommandLine,
    runServer,
    issueInvite,
  )
where

import Control.Monad (when)
import Data.Text.IO qualified as Text
import Data.Time (NominalDiffTime, getCurrentTime)
import Network.Wai.Handler.Warp
  ( defaultSettings,
    defaultShouldDisplayException,
    runSettings,
    setHost,
    setOnException,
    setOnExceptionResponse,
    setPort,
  )
import System.Exit (die)
import System.IO (stderr)
import Whorlytail.Accounts.Db (AccountsDb, insertInvite, openAccountsDb)
import Whorlytail.Accounts.Invite (inviteCodeHash, newInviteCode)
import Whorlytail.Accounts.PasswordHasher (HashingLimits (..), newPasswordHasher)
import Whorlytail.Accounts.SessionPolicy (SessionPolicy (..))
import Whorlytail.Accounts.Types (InviteCode (..))
import Whorlytail.Api.Errors (ApiError (Internal), apiErrorResponse, logInternal)
import Whorlytail.Api.Handlers (Env (..), application)
import Whorlytail.Api.RateLimit (newRateLimits)
import Whorlytail.Api.Refusals (newRefusalLog)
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
  let fromFile = Config.settings config
  db <- openAccountsOrDie config
  hasher <- newPasswordHasher (hashingLimitsFrom (Config.passwordHashing fromFile)) >>= either (die . ("whorlytail-server: " <>) . show) pure
  limits <- newRateLimits (Config.rateLimits fromFile)
  started <- getCurrentTime
  refusalLog <- newRefusalLog (Text.hPutStrLn stderr) refusalReportInterval started
  let env =
        Env
          { accountsDb = db,
            tenantsDir = Config.tenantsDir config,
            serverName = Config.serverName config,
            allowedOrigin = Config.allowedOrigin config,
            sessionPolicy = policyFrom (Config.sessions fromFile),
            passwordHasher = hasher,
            rateLimits = limits,
            refusals = refusalLog,
            clock = getCurrentTime
          }
      settings =
        setOnExceptionResponse (const (apiErrorResponse Internal)) $
          setOnException (\_ err -> when (defaultShouldDisplayException err) (logInternal err)) $
            setHost "127.0.0.1" (setPort (Config.port config) defaultSettings)
  runSettings settings (application env)

-- How often, at most, the counts of refused requests are written to the log
refusalReportInterval :: NominalDiffTime
refusalReportInterval = 60

openAccountsOrDie :: Config -> IO AccountsDb
openAccountsOrDie config =
  openAccountsDb (Config.accountsDbPath config) >>= either (die . ("whorlytail-server: " <>) . show) pure

issueInvite :: Config -> IO InviteCode
issueInvite config = do
  db <- openAccountsOrDie config
  code <- newInviteCode
  insertInvite db (inviteCodeHash code)
  pure code

policyFrom :: Config.SessionConfig -> SessionPolicy
policyFrom sessionConfig =
  SessionPolicy
    { inactivityTimeout = Config.inactivityTimeout sessionConfig,
      absoluteLifetime = Config.absoluteLifetime sessionConfig,
      touchInterval = Config.touchInterval sessionConfig
    }

hashingLimitsFrom :: Config.HashingConfig -> HashingLimits
hashingLimitsFrom hashingConfig =
  HashingLimits
    { maxConcurrent = Config.maxConcurrent hashingConfig,
      maxQueued = Config.maxQueued hashingConfig
    }
