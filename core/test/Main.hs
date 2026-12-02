module Main (main) where

import Test.Tasty (defaultMain, testGroup)
import Whorlytail.BacklogSpec qualified as BacklogSpec

main :: IO ()
main = defaultMain $ testGroup "whorlytail-core" [BacklogSpec.tests]