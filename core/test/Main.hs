module Main (main) where

import Test.Tasty (defaultMain, testGroup)
import Whorlytail.BacklogSpec qualified as BacklogSpec
import Whorlytail.TimeSpec qualified as TimeSpec

main :: IO ()
main = defaultMain $ testGroup "whorlytail-core" [BacklogSpec.tests, TimeSpec.tests]