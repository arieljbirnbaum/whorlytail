module Whorlytail.Accounts.Session
  ( Session,
    sessionAccount,
    sessionUsername,
    sessionTimeZone,
    startSession,
    authenticate,
    endSession,
  )
where

import Whorlytail.Accounts.Db (AccountsDb, deleteSession, insertSession, lookupSession)
import Whorlytail.Accounts.Token (hashToken, randomToken)
import Whorlytail.Accounts.Types (AccountId, SessionToken (..), TokenHash, Username)
import Whorlytail.Time.Zone (ZoneName)

data Session = Session
  { sessionAccount :: AccountId,
    sessionUsername :: Username,
    sessionTimeZone :: ZoneName,
    sessionTokenHash :: TokenHash
  }

sessionTokenBytes :: Int
sessionTokenBytes = 32

hashSessionToken :: SessionToken -> TokenHash
hashSessionToken (SessionToken token) = hashToken token

startSession :: AccountsDb -> AccountId -> IO SessionToken
startSession db accountId = do
  token <- SessionToken <$> randomToken sessionTokenBytes
  insertSession db (hashSessionToken token) accountId
  pure token

authenticate :: AccountsDb -> SessionToken -> IO (Maybe Session)
authenticate db token = do
  let tokenHash = hashSessionToken token
  fmap (\(accountId, name, zone) -> Session accountId name zone tokenHash) <$> lookupSession db tokenHash

endSession :: AccountsDb -> Session -> IO ()
endSession db = deleteSession db . sessionTokenHash
