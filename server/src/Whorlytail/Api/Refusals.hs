{-# LANGUAGE OverloadedStrings #-}

-- Counts of the requests that rate limiting and the hashing bound turned away, for the log.
--
-- Only counts are kept and logged, per limit: no addresses, no names, nothing that identifies a
-- caller. A flood therefore costs one line per reporting interval, not one per request.
-- Nothing runs in the background: the counts are written by the first refusal after an interval
-- has passed, so a quiet period ends the report at the last refusal and never at a timer.
module Whorlytail.Api.Refusals
  ( Refusal (..),
    RefusalLog,
    newRefusalLog,
    refused,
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

-- What turned a request away
data Refusal
  = LogInPerClientLimit
  | LogInPerUsernameLimit
  | SignUpPerClientLimit
  | ChangePasswordPerClientLimit
  | ChangePasswordPerAccountLimit
  | HashingSaturated
  deriving (Eq, Ord, Show, Enum, Bounded)

-- The same names as in the config file, where there is one
refusalName :: Refusal -> Text
refusalName LogInPerClientLimit = "logIn.perClient"
refusalName LogInPerUsernameLimit = "logIn.perUsername"
refusalName SignUpPerClientLimit = "signUp.perClient"
refusalName ChangePasswordPerClientLimit = "changePassword.perClient"
refusalName ChangePasswordPerAccountLimit = "changePassword.perAccount"
refusalName HashingSaturated = "passwordHashing"

data RefusalLog = RefusalLog
  { writeLine :: Text -> IO (),
    interval :: NominalDiffTime,
    tally :: IORef Tally
  }

-- When the counts were last written (or the start), and the counts since
data Tally = Tally UTCTime (Map Refusal Int)

-- newRefusalLog writeLine interval now
newRefusalLog :: (Text -> IO ()) -> NominalDiffTime -> UTCTime -> IO RefusalLog
newRefusalLog write every now = RefusalLog write every <$> newIORef (Tally now Map.empty)

-- Counts one refusal, and writes the counts if the interval since the last report has passed
refused :: RefusalLog -> UTCTime -> Refusal -> IO ()
refused refusalLog now refusal = do
  due <- atomicModifyIORef' (tally refusalLog) $ \(Tally since counted) ->
    let counted' = Map.insertWith (+) refusal 1 counted
     in if diffUTCTime now since >= interval refusalLog
          then (Tally now Map.empty, Just (renderReport since counted'))
          else (Tally since counted', Nothing)
  mapM_ (writeLine refusalLog) due

-- One line: from when, and a count for every limit that refused anything
renderReport :: UTCTime -> Map Refusal Int -> Text
renderReport since counted =
  Text.unwords
    ( "whorlytail-server: requests refused since"
        : Text.pack (iso8601Show since) <> ":"
        : [refusalName refusal <> "=" <> Text.pack (show count) | (refusal, count) <- Map.toList counted]
    )
