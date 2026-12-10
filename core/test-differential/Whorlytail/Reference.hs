{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Client for @whorlytail-ref@, the Lean spec's plan run as a JSON-lines process.
module Whorlytail.Reference
  ( Reference,
    Locate (..),
    locateReference,
    startReference,
    stopReference,
    Outcome (..),
    CanonicalState (..),
    CanonicalGoal (..),
    CanonicalCycle (..),
    CanonicalDue (..),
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

-- | A running reference process. It holds one plan, so give each test its own.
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

-- | Commands over the reference's natural-number uids and integer instants.
data RefCommand
  = RefSetGoal Int Text Text
  | RefRemoveGoal Int
  | RefAddDependencyEdge Int Int
  | RefRemoveDependencyEdge Int Int
  | RefSetParent Int Int
  | RefUnsetParent Int
  | RefSetStatus Text Int
  | RefAddTrack Int Int
  | RefRemoveTrack Int
  | RefMoveTrack Int Int
  | RefAddCycle Int Int Integer Integer
  | RefRemoveCycle Int
  | RefSetCycleInterval Int Integer Integer
  | RefMoveCycle Int Int
  | RefSetSchedule Int Int
  | RefUnsetSchedule Int
  | RefSetDue Int Integer
  | RefUnsetDue Int
  deriving (Eq, Show)

data Outcome
  = Accepted
  | GoalNotFound Int
  | DependencyCycle
  | TrackNotFound Int
  | CycleNotFound Int
  | CycleIntervalInvalid Integer Integer
  | CycleOverlap Int Int Int
  | CycleAlreadyExists Int
  | TrackIndexInvalid Int
  | TrackNotEmpty Int
  deriving (Eq, Show)

data CanonicalGoal = CanonicalGoal
  { goalUid :: Int,
    goalStatus :: Text
  }
  deriving (Eq, Ord, Show)

data CanonicalCycle = CanonicalCycle
  { cycleUid :: Int,
    cycleTrack :: Int,
    cycleStart :: Integer,
    cycleEnd :: Integer
  }
  deriving (Eq, Ord, Show)

data CanonicalDue = CanonicalDue
  { dueGoal :: Int,
    dueInstant :: Integer
  }
  deriving (Eq, Ord, Show)

-- | A plan in reference uids/instants; lists that the reference sorts are ascending.
data CanonicalState = CanonicalState
  { canonicalGoals :: [CanonicalGoal],
    canonicalBlocks :: [(Int, Int)],
    canonicalParents :: [(Int, Int)],
    canonicalTracks :: [Int],
    canonicalCycles :: [CanonicalCycle],
    canonicalSchedule :: [(Int, Int)],
    canonicalDues :: [CanonicalDue]
  }
  deriving (Eq, Show)

instance FromJSON CanonicalGoal where
  parseJSON = withObject "goal" $ \o ->
    CanonicalGoal <$> o .: "uid" <*> o .: "status"

instance FromJSON CanonicalCycle where
  parseJSON = withObject "cycle" $ \o ->
    CanonicalCycle <$> o .: "cycle" <*> o .: "track" <*> o .: "startTime" <*> o .: "endTime"

instance FromJSON CanonicalDue where
  parseJSON = withObject "due" $ \o ->
    CanonicalDue <$> o .: "goal" <*> o .: "due"

instance FromJSON CanonicalState where
  parseJSON = withObject "state" $ \o ->
    CanonicalState
      <$> o .: "goals"
      <*> o .: "blocks"
      <*> o .: "parents"
      <*> o .: "tracks"
      <*> o .: "cycles"
      <*> o .: "schedule"
      <*> o .: "dues"

parseOutcome :: Value -> Parser Outcome
parseOutcome = withObject "outcome" $ \o -> do
  result <- o .: "result"
  case result :: Text of
    "ok" -> pure Accepted
    "goalNotFound" -> GoalNotFound <$> o .: "uid"
    "dependencyCycle" -> pure DependencyCycle
    "trackNotFound" -> TrackNotFound <$> o .: "track"
    "cycleNotFound" -> CycleNotFound <$> o .: "cycle"
    "cycleIntervalInvalid" ->
      CycleIntervalInvalid <$> o .: "startTime" <*> o .: "endTime"
    "cycleOverlap" ->
      CycleOverlap <$> o .: "track" <*> o .: "existing" <*> o .: "attempted"
    "cycleAlreadyExists" -> CycleAlreadyExists <$> o .: "cycle"
    "trackIndexInvalid" -> TrackIndexInvalid <$> o .: "index"
    "trackNotEmpty" -> TrackNotEmpty <$> o .: "track"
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
    object
      [ "op" .= op "addDependencyEdge",
        "edge" .= object ["blocker" .= blocker, "blocked" .= blocked]
      ]
  RefRemoveDependencyEdge blocker blocked ->
    object
      [ "op" .= op "removeDependencyEdge",
        "edge" .= object ["blocker" .= blocker, "blocked" .= blocked]
      ]
  RefSetParent child parent -> object ["op" .= op "setParent", "child" .= child, "parent" .= parent]
  RefUnsetParent child -> object ["op" .= op "unsetParent", "child" .= child]
  RefSetStatus status uid -> object ["op" .= op "setStatus", "status" .= status, "uid" .= uid]
  RefAddTrack track index ->
    object ["op" .= op "addTrack", "track" .= track, "index" .= index]
  RefRemoveTrack track -> object ["op" .= op "removeTrack", "track" .= track]
  RefMoveTrack track index ->
    object ["op" .= op "moveTrack", "track" .= track, "index" .= index]
  RefAddCycle track cycleId startTime endTime ->
    object
      [ "op" .= op "addCycle",
        "track" .= track,
        "cycle" .= cycleId,
        "interval" .= object ["startTime" .= startTime, "endTime" .= endTime]
      ]
  RefRemoveCycle cycleId -> object ["op" .= op "removeCycle", "cycle" .= cycleId]
  RefSetCycleInterval cycleId startTime endTime ->
    object
      [ "op" .= op "setCycleInterval",
        "cycle" .= cycleId,
        "interval" .= object ["startTime" .= startTime, "endTime" .= endTime]
      ]
  RefMoveCycle cycleId track ->
    object ["op" .= op "moveCycle", "cycle" .= cycleId, "track" .= track]
  RefSetSchedule goal cycleId ->
    object
      [ "op" .= op "setSchedule",
        "placement" .= object ["goal" .= goal, "cycle" .= cycleId]
      ]
  RefUnsetSchedule goal -> object ["op" .= op "unsetSchedule", "goal" .= goal]
  RefSetDue goal due -> object ["op" .= op "setDue", "goal" .= goal, "due" .= due]
  RefUnsetDue goal -> object ["op" .= op "unsetDue", "goal" .= goal]
  where
    op :: Text -> Text
    op = id
