{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.RefusalsSpec (tests) where

import Data.IORef (atomicModifyIORef', newIORef, readIORef)
import Data.Time (addUTCTime)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (testCase, (@?=))
import Whorlytail.Api.ClientAddress (ClaimDisposition (..))
import Whorlytail.Api.Refusals (Refusal (..), newRefusalLog, notedClaim, refused)
import Whorlytail.TestAccounts (testStart)

tests :: TestTree
tests =
  testGroup
    "Refusal log"
    [ testCase "counts are written by the first refusal after the interval, then start again" writtenAfterInterval,
      testCase "a flood of refusals within the interval writes nothing" quietWithinInterval,
      testCase "claim dispositions are flushed with the refusal report, with no address" claimsInReport
    ]

writtenAfterInterval :: IO ()
writtenAfterInterval = do
  written <- newIORef []
  let later seconds = addUTCTime seconds testStart
  refusalLog <- newRefusalLog (\line -> atomicModifyIORef' written (\earlier -> (earlier <> [line], ()))) 60 testStart
  mapM_ (refused refusalLog (later 1)) [LogInPerClientLimit, LogInPerClientLimit, HashingSaturated]
  readIORef written >>= (@?= [])
  refused refusalLog (later 60) SignUpPerClientLimit
  readIORef written
    >>= (@?= ["whorlytail-server: requests refused since 2026-12-02T00:00:00Z: logIn.perClient=2 signUp.perClient=1 passwordHashing=1"])
  -- The next report counts from the last one
  refused refusalLog (later 90) LogInPerUsernameLimit
  refused refusalLog (later 121) LogInPerUsernameLimit
  readIORef written
    >>= (@?= ["whorlytail-server: requests refused since 2026-12-02T00:00:00Z: logIn.perClient=2 signUp.perClient=1 passwordHashing=1", "whorlytail-server: requests refused since 2026-12-02T00:01:00Z: logIn.perUsername=2"])

claimsInReport :: IO ()
claimsInReport = do
  written <- newIORef []
  let later seconds = addUTCTime seconds testStart
  refusalLog <- newRefusalLog (\line -> atomicModifyIORef' written (\earlier -> (earlier <> [line], ()))) 60 testStart
  notedClaim refusalLog (later 1) ClaimBelieved
  notedClaim refusalLog (later 2) ClaimMissing
  notedClaim refusalLog (later 3) ClaimBelieved
  readIORef written >>= (@?= [])
  refused refusalLog (later 60) LogInPerClientLimit
  readIORef written
    >>= (@?= ["whorlytail-server: requests refused since 2026-12-02T00:00:00Z: logIn.perClient=1 cfConnectingIp.believed=2 cfConnectingIp.missing=1"])

quietWithinInterval :: IO ()
quietWithinInterval = do
  written <- newIORef []
  refusalLog <- newRefusalLog (\line -> atomicModifyIORef' written (\earlier -> (earlier <> [line], ()))) 60 testStart
  mapM_ (const (refused refusalLog (addUTCTime 59 testStart) LogInPerClientLimit)) [1 .. 1000 :: Int]
  readIORef written >>= (@?= [])
