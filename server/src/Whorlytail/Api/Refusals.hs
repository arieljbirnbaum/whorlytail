{-# LANGUAGE OverloadedStrings #-}

-- Counts of the requests that rate limiting and the hashing bound turned away, and of how
-- CF-Connecting-IP was handled, for the log.
--
-- Only counts are kept and logged, per limit or claim disposition: no addresses, no names,
-- nothing that identifies a caller. A flood therefore costs one line per reporting interval,
-- not one per request. Nothing runs in the background: the counts are written by the first
-- refusal after an interval has passed, so a quiet period ends the report at the last refusal
-- and never at a timer. Claim dispositions accumulate with limited requests and are flushed
-- in that same refusal report.
module Whorlytail.Api.Refusals
  ( Refusal (..),
    RefusalLog,
    newRefusalLog,
    refused,
    notedClaim,
    renderReport,
  )
where

import Data.IORef (IORef, atomicModifyIORef', newIORef)
import Data.Map.Strict (Map)
import Data.Map.Strict qualified as Map
import Data.Text (Text)
import Data.Text qualified as Text
import Data.Time (NominalDiffTime, UTCTime, diffUTCTime)
import Data.Time.Format.ISO8601 (iso8601Show)
import Whorlytail.Api.ClientAddress (ClaimDisposition (..))

-- What turned a request away
data Refusal
  = LogInPerClientLimit
  | LogInPerUsernameLimit
  | SignUpPerClientLimit
  | ChangePasswordPerClientLimit
  | ChangePasswordPerAccountLimit
  | RequestPasswordResetPerClientLimit
  | RequestPasswordResetPerUsernameLimit
  | CompletePasswordResetPerClientLimit
  | VerifyEmailPerClientLimit
  | RequestEmailChangePerClientLimit
  | RequestEmailChangePerAccountLimit
  | HashingSaturated
  deriving (Eq, Ord, Show, Enum, Bounded)

-- The same names as in the config file, where there is one
refusalName :: Refusal -> Text
refusalName LogInPerClientLimit = "logIn.perClient"
refusalName LogInPerUsernameLimit = "logIn.perUsername"
refusalName SignUpPerClientLimit = "signUp.perClient"
refusalName ChangePasswordPerClientLimit = "changePassword.perClient"
refusalName ChangePasswordPerAccountLimit = "changePassword.perAccount"
refusalName RequestPasswordResetPerClientLimit = "requestPasswordReset.perClient"
refusalName RequestPasswordResetPerUsernameLimit = "requestPasswordReset.perUsername"
refusalName CompletePasswordResetPerClientLimit = "completePasswordReset.perClient"
refusalName VerifyEmailPerClientLimit = "verifyEmail.perClient"
refusalName RequestEmailChangePerClientLimit = "requestEmailChange.perClient"
refusalName RequestEmailChangePerAccountLimit = "requestEmailChange.perAccount"
refusalName HashingSaturated = "passwordHashing"

claimName :: ClaimDisposition -> Text
claimName ClaimBelieved = "cfConnectingIp.believed"
claimName ClaimMissing = "cfConnectingIp.missing"
claimName ClaimIgnored = "cfConnectingIp.ignored"

data RefusalLog = RefusalLog
  { writeLine :: Text -> IO (),
    interval :: NominalDiffTime,
    tally :: IORef Tally
  }

-- When the counts were last written (or the start), and the counts since
data Tally = Tally UTCTime (Map Refusal Int) (Map ClaimDisposition Int)

-- newRefusalLog writeLine interval now
newRefusalLog :: (Text -> IO ()) -> NominalDiffTime -> UTCTime -> IO RefusalLog
newRefusalLog write every now = RefusalLog write every <$> newIORef (Tally now Map.empty Map.empty)

-- Counts one refusal, and writes the counts if the interval since the last report has passed
refused :: RefusalLog -> UTCTime -> Refusal -> IO ()
refused refusalLog now refusal = do
  due <- atomicModifyIORef' (tally refusalLog) $ \(Tally since counted claims) ->
    let counted' = Map.insertWith (+) refusal 1 counted
     in if diffUTCTime now since >= interval refusalLog
          then (Tally now Map.empty Map.empty, Just (renderReport since counted' claims))
          else (Tally since counted' claims, Nothing)
  mapM_ (writeLine refusalLog) due

-- Counts how CF-Connecting-IP was handled for a limited request (present and believed, missing,
-- or ignored). Flushed with the next refusal report; no addresses are kept.
notedClaim :: RefusalLog -> UTCTime -> ClaimDisposition -> IO ()
notedClaim refusalLog _now claim =
  atomicModifyIORef' (tally refusalLog) $ \(Tally since counted claims) ->
    (Tally since counted (Map.insertWith (+) claim 1 claims), ())

-- One line: from when, a count for every limit that refused anything, and claim dispositions seen
renderReport :: UTCTime -> Map Refusal Int -> Map ClaimDisposition Int -> Text
renderReport since counted claims =
  Text.unwords
    ( "whorlytail-server: requests refused since"
        : Text.pack (iso8601Show since) <> ":"
        : [refusalName refusal <> "=" <> Text.pack (show count) | (refusal, count) <- Map.toList counted]
          <> [claimName claim <> "=" <> Text.pack (show count) | (claim, count) <- Map.toList claims]
    )
