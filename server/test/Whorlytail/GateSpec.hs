module Whorlytail.GateSpec (tests) where

import Control.Concurrent (forkIO, yield)
import Control.Concurrent.MVar (newEmptyMVar, putMVar, takeMVar)
import Control.Exception (SomeException, try)
import Control.Monad (forM_, replicateM, replicateM_, when)
import Data.IORef (atomicModifyIORef', newIORef, readIORef)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertFailure, testCase, (@?=))
import Whorlytail.Accounts.Gate (Gate, newGate, occupancy, withGate)

tests :: TestTree
tests =
  testGroup
    "Gate"
    [ testCase "no more than the allowed number run at once" neverTooManyRunning,
      testCase "past the running and waiting places, callers are turned away at once" turnedAway,
      testCase "a turn is given back when the action fails" turnReturnedOnFailure
    ]

-- Waits, without a clock, until the gate holds this many
untilOccupied :: Gate -> Int -> IO ()
untilOccupied gate expected = do
  now <- occupancy gate
  when (now /= expected) (yield >> untilOccupied gate expected)

neverTooManyRunning :: IO ()
neverTooManyRunning = do
  gate <- newGate 2 100
  running <- newIORef (0 :: Int)
  highest <- newIORef (0 :: Int)
  finished <- newEmptyMVar
  forM_ [1 .. 40 :: Int] $ \_ -> forkIO $ do
    _ <- withGate gate $ do
      now <- atomicModifyIORef' running (\n -> (n + 1, n + 1))
      atomicModifyIORef' highest (\h -> (max h now, ()))
      replicateM_ 20 yield
      atomicModifyIORef' running (\n -> (n - 1, ()))
    putMVar finished ()
  replicateM_ 40 (takeMVar finished)
  highestSeen <- readIORef highest
  (highestSeen <= 2) @?= True
  occupancy gate >>= (@?= 0)

turnedAway :: IO ()
turnedAway = do
  gate <- newGate 1 1
  holdFirst <- newEmptyMVar
  firstRunning <- newEmptyMVar
  firstDone <- newEmptyMVar
  secondDone <- newEmptyMVar
  _ <- forkIO (withGate gate (putMVar firstRunning () >> takeMVar holdFirst) >>= putMVar firstDone)
  -- The first has the turn before the second is started
  takeMVar firstRunning
  _ <- forkIO (withGate gate (pure "second") >>= putMVar secondDone)
  untilOccupied gate 2
  -- One is running, one is waiting: a third has no place
  withGate gate (pure "third") >>= (@?= Nothing)
  putMVar holdFirst ()
  takeMVar firstDone >>= (@?= Just ())
  takeMVar secondDone >>= (@?= Just "second")
  occupancy gate >>= (@?= 0)

turnReturnedOnFailure :: IO ()
turnReturnedOnFailure = do
  gate <- newGate 1 0
  failures <- replicateM 3 (try (withGate gate (ioError (userError "boom"))) :: IO (Either SomeException (Maybe ())))
  forM_ failures $ either (const (pure ())) (const (assertFailure "the action should have failed"))
  withGate gate (pure "still works") >>= (@?= Just "still works")
  occupancy gate >>= (@?= 0)
