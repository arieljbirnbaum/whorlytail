module Whorlytail.Accounts.Password
  ( PasswordHashingError (..),
    currentCost,
    hashPassword,
    verifyPassword,
  )
where

import Crypto.Error (CryptoError, eitherCryptoError)
import Crypto.KDF.Argon2 qualified as Argon2
import Crypto.Random (getRandomBytes)
import Data.Bifunctor (first)
import Data.ByteArray (constEq)
import Data.ByteString (ByteString)
import Data.ByteString qualified as ByteString
import Data.Text.Encoding (encodeUtf8)
import Whorlytail.Accounts.Types (Argon2Cost (..), Password (..), PasswordHash (..))

data PasswordHashingError
  = Argon2Failed CryptoError
  | -- Too many hashes are running or waiting; try again shortly
    HashingBusy
  deriving (Eq, Show)

currentCost :: Argon2Cost
currentCost = Argon2Cost {iterations = 3, memoryKiB = 65536, parallelism = 1}

saltBytes :: Int
saltBytes = 16

digestBytes :: Int
digestBytes = 32

hashPassword :: Password -> IO (Either PasswordHashingError PasswordHash)
hashPassword password = do
  freshSalt <- getRandomBytes saltBytes
  pure $ PasswordHash currentCost freshSalt <$> argon2id currentCost freshSalt digestBytes password

verifyPassword :: Password -> PasswordHash -> Either PasswordHashingError Bool
verifyPassword password stored =
  constEq (digest stored) <$> argon2id (cost stored) (salt stored) (ByteString.length (digest stored)) password

argon2id :: Argon2Cost -> ByteString -> Int -> Password -> Either PasswordHashingError ByteString
argon2id argon2Cost saltValue outputLength (Password plain) =
  first Argon2Failed . eitherCryptoError $
    Argon2.hash (options argon2Cost) (encodeUtf8 plain) saltValue outputLength

options :: Argon2Cost -> Argon2.Options
options argon2Cost =
  Argon2.Options
    { Argon2.iterations = iterations argon2Cost,
      Argon2.memory = memoryKiB argon2Cost,
      Argon2.parallelism = parallelism argon2Cost,
      Argon2.variant = Argon2.Argon2id,
      Argon2.version = Argon2.Version13
    }
