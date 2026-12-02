module Whorlytail.Config
  ( Config (..),
    ConfigError (..),
    loadConfig,
  )
where

import Network.Wai.Handler.Warp (Port)
import System.Environment (lookupEnv)
import Text.Read (readMaybe)

data Config = Config
  { port :: Port,
    accountsDbPath :: FilePath,
    tenantsDir :: FilePath
  }
  deriving (Eq, Show)

data ConfigError
  = MissingVariable String
  | MalformedVariable String String
  deriving (Eq, Show)

loadConfig :: IO (Either ConfigError Config)
loadConfig = do
  portVar <- required "WHORLYTAIL_PORT"
  accountsVar <- required "WHORLYTAIL_ACCOUNTS_DB"
  tenantsVar <- required "WHORLYTAIL_TENANTS_DIR"
  pure $
    Config
      <$> (portVar >>= parsePort "WHORLYTAIL_PORT")
      <*> accountsVar
      <*> tenantsVar

required :: String -> IO (Either ConfigError String)
required name = maybe (Left (MissingVariable name)) Right <$> lookupEnv name

parsePort :: String -> String -> Either ConfigError Port
parsePort name raw = case readMaybe raw of
  Just p | p > 0 && p < 65536 -> Right p
  _ -> Left (MalformedVariable name raw)
