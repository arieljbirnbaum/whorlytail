{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Config
  ( Config (..),
    ServerName (..),
    serverNameIsValid,
    AllowedOrigin (..),
    parseAllowedOrigin,
    ConfigError (..),
    loadConfig,
  )
where

import Data.Text (Text)
import Data.Text qualified as Text
import Network.Wai.Handler.Warp (Port)
import System.Environment (lookupEnv)
import Text.Read (readMaybe)

data Config = Config
  { port :: Port,
    accountsDbPath :: FilePath,
    tenantsDir :: FilePath,
    serverName :: ServerName,
    allowedOrigin :: AllowedOrigin
  }
  deriving (Eq, Show)

newtype ServerName = ServerName Text
  deriving (Eq, Show)

-- A lowercase DNS-style host name: it is the authority part of every entity URI
serverNameIsValid :: Text -> Bool
serverNameIsValid name =
  not (Text.null name)
    && Text.length name <= 253
    && Text.all (\c -> (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '.' || c == '-') name

-- The one browser origin allowed to call the API cross-origin, as a browser
-- sends it in the Origin header: scheme, host and an optional port, no path.
newtype AllowedOrigin = AllowedOrigin Text
  deriving (Eq, Show)

parseAllowedOrigin :: Text -> Maybe AllowedOrigin
parseAllowedOrigin raw = do
  authority <- Text.stripPrefix "https://" raw
  let (host, portPart) = Text.breakOn ":" authority
      portOk = case Text.stripPrefix ":" portPart of
        Nothing -> Text.null portPart
        Just digits -> not (Text.null digits) && Text.length digits <= 5 && Text.all (\c -> c >= '0' && c <= '9') digits
  if serverNameIsValid host && portOk then Just (AllowedOrigin raw) else Nothing

data ConfigError
  = MissingVariable String
  | MalformedVariable String String
  deriving (Eq, Show)

loadConfig :: IO (Either ConfigError Config)
loadConfig = do
  portVar <- required "WHORLYTAIL_PORT"
  accountsVar <- required "WHORLYTAIL_ACCOUNTS_DB"
  tenantsVar <- required "WHORLYTAIL_TENANTS_DIR"
  serverNameVar <- required "WHORLYTAIL_SERVER_NAME"
  allowedOriginVar <- required "WHORLYTAIL_ALLOWED_ORIGIN"
  pure $
    Config
      <$> (portVar >>= parsePort "WHORLYTAIL_PORT")
      <*> accountsVar
      <*> tenantsVar
      <*> (serverNameVar >>= parseServerName "WHORLYTAIL_SERVER_NAME")
      <*> (allowedOriginVar >>= parseOrigin "WHORLYTAIL_ALLOWED_ORIGIN")

required :: String -> IO (Either ConfigError String)
required name = maybe (Left (MissingVariable name)) Right <$> lookupEnv name

parsePort :: String -> String -> Either ConfigError Port
parsePort name raw = case readMaybe raw of
  Just p | p > 0 && p < 65536 -> Right p
  _ -> Left (MalformedVariable name raw)

parseServerName :: String -> String -> Either ConfigError ServerName
parseServerName name raw
  | serverNameIsValid (Text.pack raw) = Right (ServerName (Text.pack raw))
  | otherwise = Left (MalformedVariable name raw)

parseOrigin :: String -> String -> Either ConfigError AllowedOrigin
parseOrigin name raw = maybe (Left (MalformedVariable name raw)) Right (parseAllowedOrigin (Text.pack raw))
