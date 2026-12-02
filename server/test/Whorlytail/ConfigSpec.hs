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
import Whorlytail.Config (ConfigError (..), SessionConfig (..), loadConfigFile, parseDuration)

tests :: TestTree
tests =
  testGroup
    "Config file"
    [ testCase "the committed config is valid" committedConfig,
      testCase "a valid file is read" validFile,
      testCase "an unknown key is refused, at the top and inside sessions" unknownKeys,
      testCase "a missing key is refused, so nothing is defaulted" missingKeys,
      testCase "a key given twice is refused" duplicateKey,
      testCase "values of the wrong kind are refused" wrongKinds,
      testCase "unreasonable durations are refused" unreasonableDurations,
      testCase "durations that do not fit together are refused" inconsistentDurations,
      testCase "a missing, empty or malformed file is refused" unreadableFiles,
      testCase "durations are a whole number and a unit" durationSyntax
    ]

-- cabal runs the tests in the package directory
committedConfig :: IO ()
committedConfig = do
  loaded <- loadConfigFile "../deploy/bluepine/config.yaml"
  loaded @?= Right SessionConfig {inactivityTimeout = 7 * 86400, absoluteLifetime = 30 * 86400, touchInterval = 3600}

withConfig :: ByteString -> (Either ConfigError SessionConfig -> IO a) -> IO a
withConfig contents check = withSystemTempDirectory "whorlytail-config" $ \dir -> do
  let path = dir </> "config.yaml"
  ByteString.writeFile path contents
  loadConfigFile path >>= check

refused :: ByteString -> IO ()
refused contents = withConfig contents $ \loaded ->
  assertBool (show contents <> " should be refused, got " <> show loaded) (isLeft loaded)

validFile :: IO ()
validFile = withConfig (sessions ["inactivityTimeout: 2d", "absoluteLifetime: 10d", "touchInterval: 30m"]) $ \loaded ->
  loaded @?= Right SessionConfig {inactivityTimeout = 2 * 86400, absoluteLifetime = 10 * 86400, touchInterval = 1800}

sessions :: [ByteString] -> ByteString
sessions settings = ByteString.intercalate "\n" ("sessions:" : map ("  " <>) settings)

complete :: [ByteString]
complete = ["inactivityTimeout: 7d", "absoluteLifetime: 30d", "touchInterval: 1h"]

unknownKeys :: IO ()
unknownKeys = do
  refused (sessions complete <> "\nsesions: {}\n")
  refused (sessions (complete <> ["inactivityTimeOut: 1d"]))
  refused (sessions (complete <> ["secret: hunter2"]))

missingKeys :: IO ()
missingKeys = do
  mapM_ (\omitted -> refused (sessions (filter (/= omitted) complete))) complete
  refused "{}"
  refused "sessions: {}"

duplicateKey :: IO ()
duplicateKey = refused (sessions (complete <> ["touchInterval: 5m"]))

wrongKinds :: IO ()
wrongKinds = do
  refused (sessions ["inactivityTimeout: 7", "absoluteLifetime: 30d", "touchInterval: 1h"])
  refused (sessions ["inactivityTimeout: [7d]", "absoluteLifetime: 30d", "touchInterval: 1h"])
  refused (sessions ["inactivityTimeout: ~", "absoluteLifetime: 30d", "touchInterval: 1h"])
  refused (sessions ["inactivityTimeout: true", "absoluteLifetime: 30d", "touchInterval: 1h"])
  refused "sessions: 7d"
  refused "- sessions"

unreasonableDurations :: IO ()
unreasonableDurations = do
  mapM_ (\bad -> refused (sessions ["inactivityTimeout: " <> bad, "absoluteLifetime: 30d", "touchInterval: 1h"])) ["0d", "-1d", "1.5d", "7 d", "7w", "d", "", "366d", "9999999d", "+7d"]

inconsistentDurations :: IO ()
inconsistentDurations = do
  refused (sessions ["inactivityTimeout: 1h", "absoluteLifetime: 30d", "touchInterval: 1h"])
  refused (sessions ["inactivityTimeout: 1h", "absoluteLifetime: 30d", "touchInterval: 2h"])
  refused (sessions ["inactivityTimeout: 7d", "absoluteLifetime: 6d", "touchInterval: 1h"])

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
