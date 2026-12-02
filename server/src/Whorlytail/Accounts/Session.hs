module Whorlytail.Accounts.Session
  ( Session,
    sessionAccount,
    sessionUsername,
    startSession,
    authenticate,
    endSession,
  )
where

import Whorlytail.Accounts.Db (AccountsDb, deleteSession, insertSession, lookupSession)
import Whorlytail.Accounts.Token (hashToken, randomToken)
import Whorlytail.Accounts.Types (AccountId, SessionToken (..), TokenHash, Username)

data Session = Session
  { sessionAccount :: AccountId,
    sessionUsername :: Username,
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
  fmap (\(accountId, name) -> Session accountId name tokenHash) <$> lookupSession db tokenHash

endSession :: AccountsDb -> Session -> IO ()
endSession db = deleteSession db . sessionTokenHash
