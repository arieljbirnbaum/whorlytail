{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Client for @whorlytail-ref@, the Lean spec's backlog run as a JSON-lines process.
module Whorlytail.Reference
  ( Reference,
    Locate (..),
    locateReference,
    startReference,
    stopReference,
    Outcome (..),
    CanonicalState (..),
    CanonicalGoal (..),
    RefCommand (..),
    resetReference,
    runReference,
    referenceState,
  )
where

import Control.Concurrent.MVar (MVar, newMVar, withMVar)
import Data.Aeson (FromJSON (..), Value, eitherDecodeStrict, encode, object, withObject, (.:), (.=))
import Data.Aeson.Types (Parser, parseEither)
import Data.ByteString qualified as ByteString
import Data.ByteString.Char8 qualified as Char8
import Data.ByteString.Lazy qualified as Lazy
import Data.Text (Text)
import System.Directory (doesFileExist, makeAbsolute)
import System.Environment (lookupEnv)
import System.IO (BufferMode (LineBuffering), Handle, hClose, hFlush, hSetBuffering)
import System.Process (CreateProcess (..), ProcessHandle, StdStream (CreatePipe), createProcess, proc, terminateProcess, waitForProcess)

-- | A running reference process. It holds one backlog, so give each test its own.
data Reference = Reference
  { lock :: MVar (Handle, Handle),
    processHandle :: ProcessHandle
  }

data Locate
  = Found FilePath
  | Missing String

-- | @WHORLYTAIL_REF@ if set, else the Lake build output next to this package.
locateReference :: IO Locate
locateReference = do
  fromEnv <- lookupEnv "WHORLYTAIL_REF"
  path <- maybe (makeAbsolute "../spec/.lake/build/bin/whorlytail-ref") pure fromEnv
  exists <- doesFileExist path
  pure $
    if exists
      then Found path
      else
        Missing
          ( "whorlytail-ref not found at "
              <> path
              <> "; build it with `lake build whorlytail-ref` in spec/ or point WHORLYTAIL_REF at it"
          )

startReference :: FilePath -> IO Reference
startReference path = do
  (Just input, Just output, _, handle) <-
    createProcess (proc path []) {std_in = CreatePipe, std_out = CreatePipe}
  hSetBuffering input LineBuffering
  hSetBuffering output LineBuffering
  channel <- newMVar (input, output)
  pure Reference {lock = channel, processHandle = handle}

stopReference :: Reference -> IO ()
stopReference reference = do
  withMVar (lock reference) $ \(input, output) -> hClose input >> hClose output
  terminateProcess (processHandle reference)
  _ <- waitForProcess (processHandle reference)
  pure ()

-- | Commands over the reference's natural-number uids.
data RefCommand
  = RefSetGoal Int Text Text
  | RefRemoveGoal Int
  | RefAddDependencyEdge Int Int
  | RefRemoveDependencyEdge Int Int
  | RefSetParent Int Int
  | RefUnsetParent Int
  | RefSetStatus Text Int
  deriving (Eq, Show)

data Outcome
  = Accepted
  | GoalNotFound Int
  | DependencyCycle
  deriving (Eq, Show)

data CanonicalGoal = CanonicalGoal
  { goalUid :: Int,
    goalTitle :: Text,
    goalDescription :: Text,
    goalStatus :: Text
  }
  deriving (Eq, Ord, Show)

-- | A backlog in reference uids, every list ascending.
data CanonicalState = CanonicalState
  { canonicalGoals :: [CanonicalGoal],
    canonicalBlocks :: [(Int, Int)],
    canonicalParents :: [(Int, Int)],
    canonicalNextGoals :: [Int],
    canonicalFinishedWithUnfinishedChild :: [Int]
  }
  deriving (Eq, Show)

instance FromJSON CanonicalGoal where
  parseJSON = withObject "goal" $ \o ->
    CanonicalGoal <$> o .: "uid" <*> o .: "title" <*> o .: "description" <*> o .: "status"

instance FromJSON CanonicalState where
  parseJSON = withObject "state" $ \o ->
    CanonicalState
      <$> o .: "goals"
      <*> o .: "blocks"
      <*> o .: "parents"
      <*> o .: "nextGoals"
      <*> o .: "finishedWithUnfinishedChild"

parseOutcome :: Value -> Parser Outcome
parseOutcome = withObject "outcome" $ \o -> do
  result <- o .: "result"
  case result :: Text of
    "ok" -> pure Accepted
    "goalNotFound" -> GoalNotFound <$> o .: "uid"
    "dependencyCycle" -> pure DependencyCycle
    other -> fail ("unknown result " <> show other)

request :: Reference -> Value -> IO ByteString.ByteString
request reference message =
  withMVar (lock reference) $ \(input, output) -> do
    Lazy.hPut input (encode message <> "\n")
    hFlush input
    Char8.hGetLine output

decodeWith :: (Value -> Parser a) -> ByteString.ByteString -> IO a
decodeWith parser line =
  case eitherDecodeStrict line >>= parseEither parser of
    Right a -> pure a
    Left err -> fail ("whorlytail-ref answered " <> Char8.unpack line <> ": " <> err)

resetReference :: Reference -> IO ()
resetReference reference = do
  line <- request reference (object ["op" .= ("reset" :: Text)])
  outcome <- decodeWith parseOutcome line
  if outcome == Accepted then pure () else fail ("reset answered " <> show outcome)

runReference :: Reference -> RefCommand -> IO Outcome
runReference reference command = request reference (encodeCommand command) >>= decodeWith parseOutcome

referenceState :: Reference -> IO CanonicalState
referenceState reference = request reference (object ["op" .= ("state" :: Text)]) >>= decodeWith parseJSON

encodeCommand :: RefCommand -> Value
encodeCommand = \case
  RefSetGoal uid title description ->
    object ["op" .= op "setGoal", "uid" .= uid, "title" .= title, "description" .= description]
  RefRemoveGoal uid -> object ["op" .= op "removeGoal", "uid" .= uid]
  RefAddDependencyEdge blocker blocked ->
    object ["op" .= op "addDependencyEdge", "blocker" .= blocker, "blocked" .= blocked]
  RefRemoveDependencyEdge blocker blocked ->
    object ["op" .= op "removeDependencyEdge", "blocker" .= blocker, "blocked" .= blocked]
  RefSetParent child parent -> object ["op" .= op "setParent", "child" .= child, "parent" .= parent]
  RefUnsetParent child -> object ["op" .= op "unsetParent", "child" .= child]
  RefSetStatus status uid -> object ["op" .= op "setStatus", "status" .= status, "uid" .= uid]
  where
    op :: Text -> Text
    op = id
