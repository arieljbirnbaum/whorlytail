{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Server
  ( runCommandLine,
    runServer,
    issueInvite,
  )
where

import Control.Monad (when)
import Data.Text qualified as Text
import Data.Text.IO qualified as TextIO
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
import Whorlytail.Accounts.Types (DeleteAccountRejection (..), InviteCode (..), RowsDeleted (..), Username (..))
import Whorlytail.Admin.DeleteAccount (AccountDeletion (..), deleteAccount)
import Whorlytail.Api.Errors (ApiError (Internal), apiErrorResponse, logInternal)
import Whorlytail.Api.Handlers (Env (..), application)
import Whorlytail.Api.RateLimit (newRateLimits)
import Whorlytail.Api.Refusals (newRefusalLog)
import Whorlytail.Config (Config, loadConfig)
import Whorlytail.Config qualified as Config
import Whorlytail.Tenant.Erasure (TenantDataOutcome (..))

runCommandLine :: [String] -> IO ()
runCommandLine args = do
  loaded <- loadConfig
  case (loaded, args) of
    (Left err, _) -> die ("whorlytail-server: " <> show err)
    (Right config, ["serve"]) -> runServer config
    (Right config, ["issue-invite"]) -> issueInvite config >>= \(InviteCode code) -> TextIO.putStrLn code
    (Right config, ["delete-account", name, "--confirm"]) -> deleteAccountCommand config name
    (Right _, ["delete-account", _]) -> die "whorlytail-server: delete-account deletes the account and its data for good; add --confirm to do it"
    (Right _, _) -> die "usage: whorlytail-server (serve | issue-invite | delete-account USERNAME --confirm)"

runServer :: Config -> IO ()
runServer config = do
  let fromFile = Config.settings config
  db <- openAccountsOrDie config
  hasher <- newPasswordHasher (hashingLimitsFrom (Config.passwordHashing fromFile)) >>= either (die . ("whorlytail-server: " <>) . show) pure
  limits <- newRateLimits (Config.rateLimits fromFile)
  started <- getCurrentTime
  refusalLog <- newRefusalLog (TextIO.hPutStrLn stderr) refusalReportInterval started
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

deleteAccountCommand :: Config -> String -> IO ()
deleteAccountCommand config name = do
  db <- openAccountsOrDie config
  deleted <- deleteAccount db (Config.tenantsDir config) (Username (Text.pack name))
  case deleted of
    Left NoSuchAccount -> die ("whorlytail-server: there is no account named " <> show name)
    Right AccountDeletion {rowsDeleted, tenantData} -> do
      putStrLn ("deleted account " <> show name <> ": " <> describeRows rowsDeleted)
      case tenantData of
        NoTenantData -> putStrLn "no plan databases"
        TenantDataRemoved -> putStrLn "plan databases removed"
        TenantDataLeftBehind path reason ->
          die ("whorlytail-server: the account is deleted but its plan databases remain at " <> path <> " (" <> show reason <> "); remove them by hand")

describeRows :: RowsDeleted -> String
describeRows RowsDeleted {sessionsDeleted, plansDeleted, invitesDeleted} =
  show sessionsDeleted <> " sessions, " <> show plansDeleted <> " plans, " <> show invitesDeleted <> " invites"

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
