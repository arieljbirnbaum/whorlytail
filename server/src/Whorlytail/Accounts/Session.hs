module Whorlytail.Accounts.Session
  ( Session,
    sessionAccount,
    sessionUsername,
    sessionTimeZone,
    SessionFailure (..),
    startSession,
    authenticate,
    endSession,
    rotateSessions,
    resetPassword,
  )
where

import Data.Time (UTCTime)
import Whorlytail.Accounts.Db
  ( AccountsDb,
    deleteExpiredSessions,
    deleteSession,
    insertSession,
    lookupSession,
    replacePassword,
    setPasswordEndingSessions,
    touchSession,
  )
import Whorlytail.Accounts.SessionPolicy (SessionPolicy, Standing (..), standing)
import Whorlytail.Accounts.Token (hashToken, randomToken)
import Whorlytail.Accounts.Types (AccountId, PasswordHash, SessionToken (..), TokenHash, Username)
import Whorlytail.Time.Zone (ZoneName)

data Session = Session
  { sessionAccount :: AccountId,
    sessionUsername :: Username,
    sessionTimeZone :: ZoneName,
    sessionTokenHash :: TokenHash
  }

-- A session that ran out is told apart from a token that was never issued or has been swept
data SessionFailure
  = SessionUnknown
  | SessionExpired
  deriving (Eq, Show)

sessionTokenBytes :: Int
sessionTokenBytes = 32

hashSessionToken :: SessionToken -> TokenHash
hashSessionToken (SessionToken token) = hashToken token

-- Every start is a fresh token, and is when expired sessions are swept: nothing runs in the background
startSession :: AccountsDb -> SessionPolicy -> UTCTime -> AccountId -> IO SessionToken
startSession db policy now accountId = do
  deleteExpiredSessions db policy now
  token <- SessionToken <$> randomToken sessionTokenBytes
  insertSession db (hashSessionToken token) accountId now
  pure token

-- Using a session slides its inactivity timeout, recorded at most once per touch interval
authenticate :: AccountsDb -> SessionPolicy -> UTCTime -> SessionToken -> IO (Either SessionFailure Session)
authenticate db policy now token = do
  let tokenHash = hashSessionToken token
  found <- lookupSession db tokenHash
  case found of
    Nothing -> pure (Left SessionUnknown)
    Just (accountId, name, zone, times) -> case standing policy now times of
      Expired -> pure (Left SessionExpired)
      Current -> pure (Right (Session accountId name zone tokenHash))
      NeedsTouch -> do
        touchSession db tokenHash now
        pure (Right (Session accountId name zone tokenHash))

-- A new password ends every session of the account, which may be one a thief holds, and gives the
-- caller a fresh one in its place
rotateSessions :: AccountsDb -> UTCTime -> AccountId -> PasswordHash -> IO SessionToken
rotateSessions db now accountId passwordHash = do
  token <- SessionToken <$> randomToken sessionTokenBytes
  replacePassword db accountId passwordHash (hashSessionToken token) now
  pure token

-- Admin password reset: store the new hash and end every session, with no new session started
resetPassword :: AccountsDb -> AccountId -> PasswordHash -> IO ()
resetPassword = setPasswordEndingSessions

endSession :: AccountsDb -> Session -> IO ()
endSession db = deleteSession db . sessionTokenHash
