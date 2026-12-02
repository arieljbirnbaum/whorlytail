module Main (main) where

import Data.Maybe (isJust)
import System.Environment (lookupEnv)
import System.Exit (die)
import System.IO (hPutStrLn, stderr)
import Test.Tasty (defaultMain, testGroup)
import Test.Tasty.HUnit (testCase)
import Whorlytail.DifferentialSpec qualified as DifferentialSpec
import Whorlytail.Reference (Locate (..), locateReference)

-- | Skips, loudly, when the Lean reference is absent, unless WHORLYTAIL_REF_REQUIRED is set.
main :: IO ()
main = do
  located <- locateReference
  required <- isJust <$> lookupEnv "WHORLYTAIL_REF_REQUIRED"
  case located of
    Found path ->
      defaultMain (testGroup "whorlytail-core-differential" [DifferentialSpec.tests path])
    Missing why
      | required -> die why
      | otherwise -> do
          hPutStrLn stderr ("SKIPPING the differential tests: " <> why)
          defaultMain (testGroup "whorlytail-core-differential" [testCase ("skipped: " <> why) (pure ())])
