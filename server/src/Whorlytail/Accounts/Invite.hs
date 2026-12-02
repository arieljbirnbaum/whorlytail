module Whorlytail.Accounts.Invite
  ( newInviteCode,
    inviteCodeHash,
  )
where

import Whorlytail.Accounts.Token (hashToken, randomToken)
import Whorlytail.Accounts.Types (InviteCode (..), TokenHash)

inviteCodeBytes :: Int
inviteCodeBytes = 16

newInviteCode :: IO InviteCode
newInviteCode = InviteCode <$> randomToken inviteCodeBytes

inviteCodeHash :: InviteCode -> TokenHash
inviteCodeHash (InviteCode code) = hashToken code
