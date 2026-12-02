module Whorlytail.Accounts.PasswordHasher
  ( PasswordHasher (..),
    HashingLimits (..),
    newPasswordHasher,
  )
where

import Control.Exception (evaluate)
import Whorlytail.Accounts.Gate (newGate, withGate)
import Whorlytail.Accounts.Password (PasswordHashingError (..), hashPassword, verifyPassword)
import Whorlytail.Accounts.Token (randomToken)
import Whorlytail.Accounts.Types (Password (..), PasswordHash)

-- Every password hash or check takes 64 MiB, so a flood of log-ins could use all the memory.
-- Only maxConcurrent run at once, up to maxQueued more wait their turn, and the rest are turned away.
data HashingLimits = HashingLimits
  { maxConcurrent :: Int,
    maxQueued :: Int
  }
  deriving (Eq, Show)

-- The only way the server hashes or checks a password. The fields are functions so that tests can
-- watch which checks run.
data PasswordHasher = PasswordHasher
  { hash :: Password -> IO (Either PasswordHashingError PasswordHash),
    verify :: Password -> PasswordHash -> IO (Either PasswordHashingError Bool),
    -- Checked in place of the stored hash of an account that does not exist, so that a wrong
    -- password for an unknown name costs what a wrong password for a known one does
    unknownAccountHash :: PasswordHash
  }

-- The made-up hash is built here, at the cost new passwords get, from a password nobody knows
newPasswordHasher :: HashingLimits -> IO (Either PasswordHashingError PasswordHasher)
newPasswordHasher limits = do
  gate <- newGate (maxConcurrent limits) (maxQueued limits)
  let -- Argon2id's result is lazy, so it is forced inside the turn
      bounded :: IO (Either PasswordHashingError a) -> IO (Either PasswordHashingError a)
      bounded work = maybe (Left HashingBusy) id <$> withGate gate (evaluate =<< work)
  unknownPassword <- Password <$> randomToken 32
  made <- hashPassword unknownPassword
  pure $
    ( \unknown ->
        PasswordHasher
          { hash = bounded . hashPassword,
            verify = \password stored -> bounded (pure (verifyPassword password stored)),
            unknownAccountHash = unknown
          }
    )
      <$> made
