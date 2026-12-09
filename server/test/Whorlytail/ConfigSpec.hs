{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.ConfigSpec (tests) where

import Data.ByteString (ByteString)
import Data.ByteString qualified as ByteString
import Data.Either (isLeft)
import Data.Text (Text)
import System.FilePath ((</>))
import System.IO.Temp (withSystemTempDirectory)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Whorlytail.Config
  ( ConfigError (..),
    FileSettings (..),
    HashingConfig (..),
    RateLimit (..),
    RateLimitConfig (..),
    SessionConfig (..),
    loadConfigFile,
    parseDuration,
  )

tests :: TestTree
tests =
  testGroup
    "Config file"
    [ testCase "the committed config is valid" committedConfig,
      testCase "a valid file is read" validFile,
      testCase "an unknown key is refused, at every level" unknownKeys,
      testCase "a missing key is refused, so nothing is defaulted" missingKeys,
      testCase "a key given twice is refused" duplicateKey,
      testCase "values of the wrong kind are refused" wrongKinds,
      testCase "unreasonable durations are refused" unreasonableDurations,
      testCase "durations that do not fit together are refused" inconsistentDurations,
      testCase "rate limits and hashing bounds outside their range are refused" outOfRange,
      testCase "a missing, empty or malformed file is refused" unreadableFiles,
      testCase "durations are a whole number and a unit" durationSyntax
    ]

-- cabal runs the tests in the package directory
committedConfig :: IO ()
committedConfig = do
  loaded <- loadConfigFile "../deploy/server/config.yaml"
  fmap sessions loaded @?= Right SessionConfig {inactivityTimeout = 7 * 86400, absoluteLifetime = 30 * 86400, touchInterval = 3600}
  fmap passwordHashing loaded @?= Right HashingConfig {maxConcurrent = 2, maxQueued = 8}
  fmap (logInPerClient . rateLimits) loaded @?= Right RateLimit {allowedAttempts = 30, window = 900}
  fmap (logInPerUsername . rateLimits) loaded @?= Right RateLimit {allowedAttempts = 60, window = 900}

-- A whole file is a list of sections, each with its own lines
type Section = (ByteString, [ByteString])

render :: [Section] -> ByteString
render sections = ByteString.intercalate "\n" (concat [name <> ":" : map ("  " <>) body | (name, body) <- sections]) <> "\n"

validSections :: [Section]
validSections =
  [ ("sessions", ["inactivityTimeout: 7d", "absoluteLifetime: 30d", "touchInterval: 1h"]),
    ( "rateLimits",
      [ "logIn:",
        "  perClient: {attempts: 30, per: 15m}",
        "  perUsername: {attempts: 60, per: 15m}",
        "signUp:",
        "  perClient: {attempts: 5, per: 1h}",
        "changePassword:",
        "  perClient: {attempts: 5, per: 15m}",
        "  perAccount: {attempts: 10, per: 15m}",
        "maxTrackedKeys: 20000"
      ]
    ),
    ("passwordHashing", ["maxConcurrent: 2", "maxQueued: 8"])
  ]

-- The valid file, with one section replaced
with :: ByteString -> [ByteString] -> [Section]
with name body = [if sectionName == name then (name, body) else (sectionName, existing) | (sectionName, existing) <- validSections]

withLoaded :: ByteString -> (Either ConfigError FileSettings -> IO a) -> IO a
withLoaded contents check = withSystemTempDirectory "whorlytail-config" $ \dir -> do
  let path = dir </> "config.yaml"
  ByteString.writeFile path contents
  loadConfigFile path >>= check

refused :: ByteString -> IO ()
refused contents = withLoaded contents $ \loaded ->
  assertBool (show contents <> " should be refused, got " <> show loaded) (isLeft loaded)

refusedSections :: [Section] -> IO ()
refusedSections = refused . render

validFile :: IO ()
validFile = withLoaded (render (with "sessions" ["inactivityTimeout: 2d", "absoluteLifetime: 10d", "touchInterval: 30m"])) $ \loaded ->
  fmap sessions loaded @?= Right SessionConfig {inactivityTimeout = 2 * 86400, absoluteLifetime = 10 * 86400, touchInterval = 1800}

unknownKeys :: IO ()
unknownKeys = do
  refused (render validSections <> "sesions: {}\n")
  refusedSections (with "sessions" ["inactivityTimeout: 7d", "absoluteLifetime: 30d", "touchInterval: 1h", "secret: hunter2"])
  refusedSections (with "rateLimits" ["logIn:", "  perClient: {attempts: 10, per: 15m}", "  perUsername: {attempts: 20, per: 15m}", "  perPlanet: {attempts: 1, per: 1h}", "signUp:", "  perClient: {attempts: 5, per: 1h}", "changePassword:", "  perClient: {attempts: 5, per: 15m}", "  perAccount: {attempts: 10, per: 15m}", "maxTrackedKeys: 20000"])
  refusedSections (with "rateLimits" ["logIn:", "  perClient: {attempts: 10, per: 15m, burst: 3}", "  perUsername: {attempts: 20, per: 15m}", "signUp:", "  perClient: {attempts: 5, per: 1h}", "changePassword:", "  perClient: {attempts: 5, per: 15m}", "  perAccount: {attempts: 10, per: 15m}", "maxTrackedKeys: 20000"])
  refusedSections (with "passwordHashing" ["maxConcurrent: 2", "maxQueued: 8", "memory: 64"])

missingKeys :: IO ()
missingKeys = do
  mapM_ (\omitted -> refusedSections [section | section@(name, _) <- validSections, name /= omitted]) ["sessions", "rateLimits", "passwordHashing"]
  mapM_ (\omitted -> refusedSections (with "sessions" (filter (/= omitted) ["inactivityTimeout: 7d", "absoluteLifetime: 30d", "touchInterval: 1h"]))) ["inactivityTimeout: 7d", "absoluteLifetime: 30d", "touchInterval: 1h"]
  mapM_ (\omitted -> refusedSections (with "passwordHashing" (filter (/= omitted) ["maxConcurrent: 2", "maxQueued: 8"]))) ["maxConcurrent: 2", "maxQueued: 8"]
  refusedSections (with "rateLimits" ["maxTrackedKeys: 20000"])
  refusedSections (with "rateLimits" ["logIn:", "  perClient: {attempts: 10, per: 15m}", "signUp:", "  perClient: {attempts: 5, per: 1h}", "changePassword:", "  perClient: {attempts: 5, per: 15m}", "  perAccount: {attempts: 10, per: 15m}", "maxTrackedKeys: 20000"])
  refusedSections (with "rateLimits" ["logIn:", "  perClient: {attempts: 10}", "  perUsername: {attempts: 20, per: 15m}", "signUp:", "  perClient: {attempts: 5, per: 1h}", "changePassword:", "  perClient: {attempts: 5, per: 15m}", "  perAccount: {attempts: 10, per: 15m}", "maxTrackedKeys: 20000"])
  refused "{}"

duplicateKey :: IO ()
duplicateKey = refusedSections (with "sessions" ["inactivityTimeout: 7d", "absoluteLifetime: 30d", "touchInterval: 1h", "touchInterval: 5m"])

wrongKinds :: IO ()
wrongKinds = do
  mapM_
    (\bad -> refusedSections (with "sessions" ["inactivityTimeout: " <> bad, "absoluteLifetime: 30d", "touchInterval: 1h"]))
    ["7", "[7d]", "~", "true"]
  mapM_
    (\bad -> refusedSections (with "passwordHashing" ["maxConcurrent: " <> bad, "maxQueued: 8"]))
    ["\"2\"", "2.5", "~", "true", "[2]", "1e30"]
  refused "sessions: 7d"
  refused "- sessions"

unreasonableDurations :: IO ()
unreasonableDurations =
  mapM_
    (\bad -> refusedSections (with "sessions" ["inactivityTimeout: " <> bad, "absoluteLifetime: 30d", "touchInterval: 1h"]))
    ["0d", "-1d", "1.5d", "7 d", "7w", "d", "", "366d", "9999999d", "+7d"]

inconsistentDurations :: IO ()
inconsistentDurations = do
  refusedSections (with "sessions" ["inactivityTimeout: 1h", "absoluteLifetime: 30d", "touchInterval: 1h"])
  refusedSections (with "sessions" ["inactivityTimeout: 1h", "absoluteLifetime: 30d", "touchInterval: 2h"])
  refusedSections (with "sessions" ["inactivityTimeout: 7d", "absoluteLifetime: 6d", "touchInterval: 1h"])

outOfRange :: IO ()
outOfRange = do
  mapM_
    (\bad -> refusedSections (with "passwordHashing" ["maxConcurrent: " <> bad, "maxQueued: 8"]))
    ["0", "-1", "65"]
  mapM_
    (\bad -> refusedSections (with "passwordHashing" ["maxConcurrent: 2", "maxQueued: " <> bad]))
    ["-1", "10001"]
  mapM_
    (\bad -> refusedSections (with "rateLimits" (limitsWith ("{attempts: " <> bad <> ", per: 15m}") "20000")))
    ["0", "-5", "100001"]
  mapM_
    (\bad -> refusedSections (with "rateLimits" (limitsWith "{attempts: 10, per: 15m}" bad)))
    ["99", "10000001", "0"]
  refusedSections (with "rateLimits" (limitsWith "{attempts: 10, per: 0s}" "20000"))
  where
    limitsWith logIn tracked =
      [ "logIn:",
        "  perClient: " <> logIn,
        "  perUsername: {attempts: 20, per: 15m}",
        "signUp:",
        "  perClient: {attempts: 5, per: 1h}",
        "changePassword:",
        "  perClient: {attempts: 5, per: 15m}",
        "  perAccount: {attempts: 10, per: 15m}",
        "maxTrackedKeys: " <> tracked
      ]

unreadableFiles :: IO ()
unreadableFiles = do
  refused ""
  refused "sessions: ["
  missing <- loadConfigFile "/nonexistent/whorlytail-config.yaml"
  case missing of
    Left (UnreadableConfigFile _ _) -> pure ()
    other -> assertFailure ("expected an unreadable file, got " <> show other)

durationSyntax :: IO ()
durationSyntax = do
  map parseDuration ["1s", "90s", "15m", "12h", "7d", "365d"] @?= map Right [1, 90, 900, 43200, 604800, 365 * 86400]
  mapM_ (\bad -> assertBool (show (bad :: Text)) (isLeft (parseDuration bad))) ["", "7", "d", "0s", "7D", "7x", "007x", "1e3s", "-1s", "1000000s", "366d"]
