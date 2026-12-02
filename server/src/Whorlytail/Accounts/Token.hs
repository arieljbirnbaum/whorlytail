module Whorlytail.Accounts.Token
  ( randomToken,
    hashToken,
  )
where

import Crypto.Hash (SHA256 (..), hashWith)
import Crypto.Random (getRandomBytes)
import Data.ByteArray (convert)
import Data.ByteArray.Encoding (Base (Base64URLUnpadded), convertToBase)
import Data.ByteString (ByteString)
import Data.Text (Text)
import Data.Text.Encoding (decodeASCII, encodeUtf8)
import Whorlytail.Accounts.Types (TokenHash (..))

randomToken :: Int -> IO Text
randomToken byteCount = do
  bytes <- getRandomBytes byteCount :: IO ByteString
  pure (decodeASCII (convertToBase Base64URLUnpadded bytes))

hashToken :: Text -> TokenHash
hashToken = TokenHash . convert . hashWith SHA256 . encodeUtf8
