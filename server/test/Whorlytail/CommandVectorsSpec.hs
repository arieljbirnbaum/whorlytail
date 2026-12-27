{-# LANGUAGE DeriveAnyClass #-}
{-# LANGUAGE DerivingStrategies #-}
{-# LANGUAGE OverloadedStrings #-}

-- | The command vectors in @wire/fixtures/backlog-commands.json@. The web client
-- applies commands before the server answers and runs the same file, so both
-- sides must agree on it.
--
-- To add a vector, write its name, @before@ and commands, and run this suite with
-- @WHORLYTAIL_WRITE_VECTORS=1@ to fill in what the server answers.
module Whorlytail.CommandVectorsSpec (tests) where

import Autodocodec (parseJSONVia, toJSONVia)
import Control.Monad (foldM)
import Data.Aeson (FromJSON, ToJSON, Value (..), eitherDecodeFileStrict, encode)
import Data.Aeson.Key qualified as Key
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (parseEither)
import Data.Bifunctor (first)
import Data.ByteString.Lazy qualified as LazyByteString
import Data.Foldable (for_)
import Data.HashMap.Strict qualified as HashMap
import Data.Maybe (fromMaybe)
import Data.Set (Set)
import Data.Set qualified as Set
import Data.Text (Text)
import Data.Text qualified as Text
import GHC.Generics (Generic)
import System.Environment (lookupEnv)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertFailure, testCase, (@?=))
import Whorlytail.Api.BacklogCommandResult (backlogCommandOutcome)
import Whorlytail.BacklogCommand (SomeBacklogCommand (..), applyBacklogCommand, parseBacklogCommand)
import Whorlytail.Json (decodePlan, decodeWith, encodePlan, plainPlanIds)
import Whorlytail.Plan (Plan)
import Whorlytail.Wire.Command (backlogCommandUnion)
import Whorlytail.Wire.Rejection (rejectionValueCodec)
import Whorlytail.Wire.Union (CommandUnion (..))

data Vector = Vector
  { name :: Text,
    before :: Value,
    steps :: [Step],
    after :: Value
  }
  deriving stock (Eq, Generic, Show)
  deriving anyclass (FromJSON, ToJSON)

-- | @rejected@ is null when the command was accepted. A refused command changes nothing.
data Step = Step
  { command :: Value,
    rejected :: Value
  }
  deriving stock (Eq, Generic, Show)
  deriving anyclass (FromJSON, ToJSON)

tests :: TestTree
tests =
  testGroup
    "Command vectors"
    [ testCase "the server answers every vector as written" serverAgrees,
      testCase "every rejection has the published shape" rejectionsMatchTheirCodec,
      testCase "the vectors use every command and reach every refusal" vectorsCoverTheRules
    ]

vectorFile :: FilePath
vectorFile = "../wire/fixtures/backlog-commands.json"

readVectors :: IO [Vector]
readVectors = eitherDecodeFileStrict vectorFile >>= either assertFailure pure

serverAgrees :: IO ()
serverAgrees = do
  vectors <- readVectors
  answered <- either assertFailure pure (traverse answer vectors)
  writing <- lookupEnv "WHORLYTAIL_WRITE_VECTORS"
  case writing of
    Just "1" -> LazyByteString.writeFile vectorFile (onePerLine answered)
    _ -> for_ (zip answered vectors) (uncurry (@?=))

onePerLine :: [Vector] -> LazyByteString.ByteString
onePerLine vectors = "[\n" <> LazyByteString.intercalate ",\n" (map encode vectors) <> "\n]\n"

answer :: Vector -> Either String Vector
answer vector = first ((Text.unpack (name vector) <> ": ") <>) $ do
  start <- first show (decodePlan plainPlanIds (before vector))
  (reversed, end) <- foldM answerStep ([], start) (steps vector)
  pure
    vector
      { before = encodePlan plainPlanIds start,
        steps = reverse reversed,
        after = encodePlan plainPlanIds end
      }

answerStep :: ([Step], Plan) -> Step -> Either String ([Step], Plan)
answerStep (earlier, plan) step = do
  fields <- case command step of
    Object fields -> Right fields
    other -> Left ("not a command: " <> show other)
  SomeBacklogCommand parsed <- first show (decodeWith (parseBacklogCommand plainPlanIds []) fields)
  let (result, changed) = applyBacklogCommand parsed plan
      refusal = either id (const Null) (backlogCommandOutcome plainPlanIds parsed result)
  pure (step {rejected = refusal} : earlier, fromMaybe plan changed)

refusals :: [Vector] -> [Value]
refusals vectors = [refusal | vector <- vectors, Step {rejected = refusal} <- steps vector, refusal /= Null]

rejectionsMatchTheirCodec :: IO ()
rejectionsMatchTheirCodec = do
  vectors <- readVectors
  for_ (refusals vectors) $ \refusal ->
    fmap (toJSONVia rejectionValueCodec) (parseEither (parseJSONVia rejectionValueCodec) refusal) @?= Right refusal

vectorsCoverTheRules :: IO ()
vectorsCoverTheRules = do
  vectors <- readVectors
  let commands = [given | vector <- vectors, Step {command = given} <- steps vector]
  missingFrom (Set.fromList (HashMap.keys (commandDecoders backlogCommandUnion))) (Set.fromList (concatMap tag commands))
  missingFrom reachable (foldMap refusalPaths (refusals vectors))
  where
    missingFrom expected found = Set.toList (expected `Set.difference` found) @?= []
    tag (Object fields) | Just (String found) <- KeyMap.lookup "command" fields = [found]
    tag _ = []

-- | What a plan command can be refused for, alone and as a step of a bulk.
reachable :: Set Text
reachable =
  Set.fromList $
    ["dependencyCycle", "invalidBacklog.unknownGoal", "invalidBacklog.dependencyCycle"]
      <> stepRefusals
      <> map ("commandFailed." <>) stepRefusals
  where
    stepRefusals =
      [ "goalNotFound",
        "trackNotFound",
        "cycleNotFound",
        "cycleIntervalInvalid",
        "cycleOverlap",
        "cycleAlreadyExists",
        "trackIndexInvalid",
        "trackNotEmpty",
        "timeZoneInvalid"
      ]

refusalPaths :: Value -> Set Text
refusalPaths (Object fields) = foldMap path (KeyMap.toList fields)
  where
    path (key, Object inner)
      | key `elem` ["commandFailed", "invalidBacklog"] =
          Set.fromList [Key.toText key <> "." <> Key.toText detail | detail <- KeyMap.keys inner]
    path (key, _) = Set.singleton (Key.toText key)
refusalPaths _ = Set.empty
