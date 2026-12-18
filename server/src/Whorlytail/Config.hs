{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Config
  ( Config (..),
    ServerName (..),
    serverNameIsValid,
    AllowedOrigins (..),
    parseAllowedOrigins,
    parseOneAllowedOrigin,
    FileSettings (..),
    SessionConfig (..),
    RateLimitConfig (..),
    RateLimit (..),
    HashingConfig (..),
    MailFileSettings (..),
    MailDelivery (..),
    SmtpFileSettings (..),
    LoadedMail (..),
    mailIdentityOf,
    parseFileSettings,
    parseDuration,
    ConfigError (..),
    loadConfig,
    loadConfigFile,
  )
where

import Control.Monad (unless, when)
import Data.Bifunctor (first)
import Data.Aeson (Object, Value (..), withObject, (.:))
import Data.Aeson.Key (Key)
import Data.Aeson.Key qualified as Key
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (Parser, parseEither)
import Data.Char (digitToInt, isAsciiLower, isDigit)
import Data.List (nub)
import Data.List.NonEmpty (NonEmpty ((:|)))
import Data.Text (Text)
import Data.Text qualified as Text
import Data.Time (NominalDiffTime)
import Data.Yaml (decodeFileWithWarnings, prettyPrintParseException)
import Network.Socket (PortNumber)
import Network.Wai.Handler.Warp (Port)
import System.Environment (lookupEnv)
import Text.Read (readMaybe)
import Whorlytail.Accounts.Types (Email (..), checkEmail)
import Whorlytail.Mail (MailIdentity (..))

data Config = Config
  { port :: Port,
    accountsDbPath :: FilePath,
    tenantsDir :: FilePath,
    serverName :: ServerName,
    allowedOrigins :: AllowedOrigins,
    settings :: FileSettings,
    mail :: LoadedMail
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

-- Exact browser origins allowed to call the API cross-origin, as a browser
-- sends them in the Origin header: scheme, host and an optional port, no path.
-- At least one; never a wildcard. Order is the order written in configuration.
newtype AllowedOrigins = AllowedOrigins (NonEmpty Text)
  deriving (Eq, Show)

parseOneAllowedOrigin :: Text -> Maybe Text
parseOneAllowedOrigin raw = do
  authority <- Text.stripPrefix "https://" raw
  let (host, portPart) = Text.breakOn ":" authority
      portOk = case Text.stripPrefix ":" portPart of
        Nothing -> Text.null portPart
        Just digits -> not (Text.null digits) && Text.length digits <= 5 && Text.all (\c -> c >= '0' && c <= '9') digits
  if serverNameIsValid host && portOk then Just raw else Nothing

-- Comma-separated exact origins, no spaces around the commas, no empty parts,
-- no duplicates. One origin alone is still valid.
parseAllowedOrigins :: Text -> Maybe AllowedOrigins
parseAllowedOrigins raw = do
  let parts = Text.splitOn "," raw
  parsed <- traverse parseOneAllowedOrigin parts
  case parsed of
    [] -> Nothing
    firstOrigin : rest
      | length (nub parsed) /= length parsed -> Nothing
      | otherwise -> Just (AllowedOrigins (firstOrigin :| rest))

-- Everything the YAML file holds
data FileSettings = FileSettings
  { sessions :: SessionConfig,
    rateLimits :: RateLimitConfig,
    passwordHashing :: HashingConfig,
    mailSettings :: MailFileSettings
  }
  deriving (Eq, Show)

-- How long sessions live. See Accounts.SessionPolicy for what each value does.
data SessionConfig = SessionConfig
  { inactivityTimeout :: NominalDiffTime,
    absoluteLifetime :: NominalDiffTime,
    touchInterval :: NominalDiffTime
  }
  deriving (Eq, Show)

-- At most this many attempts in any window, refilling steadily: a token bucket of that size
data RateLimit = RateLimit
  { allowedAttempts :: Int,
    window :: NominalDiffTime
  }
  deriving (Eq, Show)

-- Who may try how often. A client is an IP address; usernames are only counted when they could exist.
data RateLimitConfig = RateLimitConfig
  { logInPerClient :: RateLimit,
    logInPerUsername :: RateLimit,
    signUpPerClient :: RateLimit,
    changePasswordPerClient :: RateLimit,
    changePasswordPerAccount :: RateLimit,
    requestPasswordResetPerClient :: RateLimit,
    requestPasswordResetPerUsername :: RateLimit,
    completePasswordResetPerClient :: RateLimit,
    verifyEmailPerClient :: RateLimit,
    requestEmailChangePerClient :: RateLimit,
    requestEmailChangePerAccount :: RateLimit,
    -- What each limiter remembers at most, so that a flood of different clients cannot fill the memory
    maxTrackedKeys :: Int
  }
  deriving (Eq, Show)

-- Argon2id takes 64 MiB for each password check or hash, so only so many may run at once
data HashingConfig = HashingConfig
  { maxConcurrent :: Int,
    -- Requests waiting for a turn; beyond that they are turned away
    maxQueued :: Int
  }
  deriving (Eq, Show)

data SmtpFileSettings = SmtpFileSettings
  { smtpHost :: Text,
    smtpPort :: PortNumber,
    smtpUsername :: Text
  }
  deriving (Eq, Show)

data MailDelivery
  = MailDeliveryLog
  | MailDeliverySmtp SmtpFileSettings
  deriving (Eq, Show)

data MailFileSettings = MailFileSettings
  { mailFromAddress :: Email,
    mailFromName :: Text,
    mailAppOrigin :: Text,
    emailVerificationLifetime :: NominalDiffTime,
    passwordResetLifetime :: NominalDiffTime,
    mailDelivery :: MailDelivery
  }
  deriving (Eq, Show)

-- File settings plus the SMTP password when delivery is smtp (from the environment).
data LoadedMail
  = LoadedMailLog MailFileSettings
  | LoadedMailSmtp MailFileSettings String
  deriving (Eq, Show)

data ConfigError
  = MissingVariable String
  | MalformedVariable String String
  | UnreadableConfigFile FilePath String
  | InvalidConfigFile FilePath String
  deriving (Eq, Show)

-- The most any duration in the config file may be. Nothing here needs longer, and a bound keeps typos out.
longestDuration :: NominalDiffTime
longestDuration = 365 * 86400

-- Settings that can be committed live in a YAML file, whose path is the one required variable for it.
-- The SMTP password is not in the file; loadConfig reads WHORLYTAIL_SMTP_PASSWORD when delivery is smtp.
--
-- The file is checked in full: a key it does not know, a key that is missing, a key given twice,
-- a value of the wrong kind or an unreasonable value each stop the server from starting.
parseFileSettings :: Value -> Either String FileSettings
parseFileSettings = parseEither $ withObject "config file" $ \top -> do
  onlyKeys "config file" ["sessions", "rateLimits", "passwordHashing", "mail"] top
  FileSettings
    <$> (top .: "sessions" >>= withObject "sessions" sessionSettings)
    <*> (top .: "rateLimits" >>= withObject "rateLimits" rateLimitSettings)
    <*> (top .: "passwordHashing" >>= withObject "passwordHashing" hashingSettings)
    <*> (top .: "mail" >>= withObject "mail" mailFileSettings)
  where
    sessionSettings fields = do
      onlyKeys "sessions" ["inactivityTimeout", "absoluteLifetime", "touchInterval"] fields
      inactivity <- duration fields "inactivityTimeout"
      absolute <- duration fields "absoluteLifetime"
      touch <- duration fields "touchInterval"
      unless (touch < inactivity) (fail "touchInterval must be shorter than inactivityTimeout")
      unless (inactivity <= absolute) (fail "inactivityTimeout must not be longer than absoluteLifetime")
      pure (SessionConfig inactivity absolute touch)
    rateLimitSettings fields = do
      onlyKeys
        "rateLimits"
        [ "logIn",
          "signUp",
          "changePassword",
          "requestPasswordReset",
          "completePasswordReset",
          "verifyEmail",
          "requestEmailChange",
          "maxTrackedKeys"
        ]
        fields
      logIn <- subsection fields "logIn" ["perClient", "perUsername"]
      signUp <- subsection fields "signUp" ["perClient"]
      changePassword <- subsection fields "changePassword" ["perClient", "perAccount"]
      requestPasswordReset <- subsection fields "requestPasswordReset" ["perClient", "perUsername"]
      completePasswordReset <- subsection fields "completePasswordReset" ["perClient"]
      verifyEmail <- subsection fields "verifyEmail" ["perClient"]
      requestEmailChange <- subsection fields "requestEmailChange" ["perClient", "perAccount"]
      RateLimitConfig
        <$> limit logIn "perClient"
        <*> limit logIn "perUsername"
        <*> limit signUp "perClient"
        <*> limit changePassword "perClient"
        <*> limit changePassword "perAccount"
        <*> limit requestPasswordReset "perClient"
        <*> limit requestPasswordReset "perUsername"
        <*> limit completePasswordReset "perClient"
        <*> limit verifyEmail "perClient"
        <*> limit requestEmailChange "perClient"
        <*> limit requestEmailChange "perAccount"
        <*> bounded fields "maxTrackedKeys" (100, 10_000_000)
    hashingSettings fields = do
      onlyKeys "passwordHashing" ["maxConcurrent", "maxQueued"] fields
      HashingConfig <$> bounded fields "maxConcurrent" (1, 64) <*> bounded fields "maxQueued" (0, 10_000)
    mailFileSettings fields = do
      onlyKeys
        "mail"
        [ "fromAddress",
          "fromName",
          "appOrigin",
          "emailVerificationLifetime",
          "passwordResetLifetime",
          "delivery"
        ]
        fields
      fromAddress <- fields .: "fromAddress" >>= parseEmailField
      fromName <- fields .: "fromName" >>= nonEmptyText "fromName"
      appOrigin <- fields .: "appOrigin" >>= parseAppOrigin
      MailFileSettings fromAddress fromName appOrigin
        <$> duration fields "emailVerificationLifetime"
        <*> duration fields "passwordResetLifetime"
        <*> (fields .: "delivery" >>= withObject "delivery" parseDelivery)
    parseDelivery fields = do
      kind <- fields .: "kind"
      case kind :: Text of
        "log" -> do
          onlyKeys "delivery" ["kind"] fields
          pure MailDeliveryLog
        "smtp" -> do
          onlyKeys "delivery" ["kind", "host", "port", "username"] fields
          host <- fields .: "host" >>= nonEmptyText "host"
          portValue <- fields .: "port"
          unless (portValue >= 1 && portValue <= 65535) (fail "port must be between 1 and 65535")
          username <- fields .: "username" >>= nonEmptyText "username"
          pure (MailDeliverySmtp (SmtpFileSettings host (fromIntegral (portValue :: Int)) username))
        _ -> fail ("delivery.kind must be \"log\" or \"smtp\", not " <> show kind)
    parseEmailField raw = case checkEmail raw of
      Left _ -> fail "fromAddress is not a usable email address"
      Right address -> pure address
    nonEmptyText label raw =
      if Text.null (Text.strip raw)
        then fail (label <> " must not be empty")
        else pure raw
    parseAppOrigin raw = case parseOneAllowedOrigin raw of
      Nothing -> fail "appOrigin must be an https origin with no path"
      Just origin -> pure origin

-- A section of the file that holds nothing but the named keys
subsection :: Object -> Key -> [Key] -> Parser Object
subsection fields name allowed = do
  inner <- fields .: name >>= withObject (Key.toString name) pure
  onlyKeys (Key.toString name) allowed inner
  pure inner

limit :: Object -> Key -> Parser RateLimit
limit fields key = do
  inner <- subsection fields key ["attempts", "per"]
  RateLimit <$> bounded inner "attempts" (1, 100_000) <*> duration inner "per"

bounded :: Object -> Key -> (Int, Int) -> Parser Int
bounded fields key (least, most) = do
  value <- fields .: key
  unless (least <= value && value <= most) (fail (show key <> " must be between " <> show least <> " and " <> show most))
  pure value

onlyKeys :: String -> [Key] -> Object -> Parser ()
onlyKeys section allowed fields = case filter (`notElem` allowed) (KeyMap.keys fields) of
  [] -> pure ()
  unknown -> fail (section <> " has unknown keys " <> show unknown)

duration :: Object -> Key -> Parser NominalDiffTime
duration fields key = do
  raw <- fields .: key
  either (\problem -> fail (show key <> ": " <> problem)) pure (parseDuration raw)

-- A whole number and a unit: "90s", "15m", "12h" or "7d". Zero and anything over a year are refused.
parseDuration :: Text -> Either String NominalDiffTime
parseDuration raw = do
  let (digits, unit) = Text.span isDigit raw
  when (Text.null digits || Text.length digits > 6) (Left "expected a whole number and a unit, like 7d")
  seconds <- case Text.unpack unit of
    [u] | isAsciiLower u -> maybe (Left "the unit must be s, m, h or d") Right (lookup u [('s', 1), ('m', 60), ('h', 3600), ('d', 86400)])
    _ -> Left "expected a whole number and a unit, like 7d"
  let parsed = fromInteger (Text.foldl' (\total digit -> total * 10 + toInteger (digitToInt digit)) 0 digits * seconds)
  when (parsed <= 0) (Left "must be more than zero")
  when (parsed > longestDuration) (Left "must be at most 365d")
  pure parsed

loadConfigFile :: FilePath -> IO (Either ConfigError FileSettings)
loadConfigFile path = do
  decoded <- decodeFileWithWarnings path
  pure $ case decoded of
    Left problem -> Left (UnreadableConfigFile path (prettyPrintParseException problem))
    Right (warnings@(_ : _), _) -> Left (InvalidConfigFile path (show warnings))
    Right ([], value) -> first (InvalidConfigFile path) (parseFileSettings value)

loadConfig :: IO (Either ConfigError Config)
loadConfig = do
  portVar <- required "WHORLYTAIL_PORT"
  accountsVar <- required "WHORLYTAIL_ACCOUNTS_DB"
  tenantsVar <- required "WHORLYTAIL_TENANTS_DIR"
  serverNameVar <- required "WHORLYTAIL_SERVER_NAME"
  allowedOriginsVar <- required "WHORLYTAIL_ALLOWED_ORIGIN"
  configFileVar <- required "WHORLYTAIL_CONFIG"
  settingsLoaded <- either (pure . Left) loadConfigFile configFileVar
  smtpPassword <- lookupEnv "WHORLYTAIL_SMTP_PASSWORD"
  pure $ do
    settingsValue <- settingsLoaded
    loadedMail <- loadMail (mailSettings settingsValue) smtpPassword
    Config
      <$> (portVar >>= parsePort "WHORLYTAIL_PORT")
      <*> accountsVar
      <*> tenantsVar
      <*> (serverNameVar >>= parseServerName "WHORLYTAIL_SERVER_NAME")
      <*> (allowedOriginsVar >>= parseOrigins "WHORLYTAIL_ALLOWED_ORIGIN")
      <*> pure settingsValue
      <*> pure loadedMail

loadMail :: MailFileSettings -> Maybe String -> Either ConfigError LoadedMail
loadMail settings smtpPassword = case mailDelivery settings of
  MailDeliveryLog -> Right (LoadedMailLog settings)
  MailDeliverySmtp _ -> case smtpPassword of
    Nothing -> Left (MissingVariable "WHORLYTAIL_SMTP_PASSWORD")
    Just "" -> Left (MalformedVariable "WHORLYTAIL_SMTP_PASSWORD" "")
    Just password -> Right (LoadedMailSmtp settings password)

mailIdentityOf :: MailFileSettings -> MailIdentity
mailIdentityOf settings =
  MailIdentity
    { identityFromAddress = mailFromAddress settings,
      identityFromName = mailFromName settings,
      identityAppOrigin = mailAppOrigin settings
    }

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

parseOrigins :: String -> String -> Either ConfigError AllowedOrigins
parseOrigins name raw = maybe (Left (MalformedVariable name raw)) Right (parseAllowedOrigins (Text.pack raw))
