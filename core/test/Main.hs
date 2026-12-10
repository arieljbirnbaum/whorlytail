module Main (main) where

import Test.Tasty (defaultMain, testGroup)
import Whorlytail.BacklogSpec qualified as BacklogSpec
import Whorlytail.PlanSpec qualified as PlanSpec
import Whorlytail.TimeSpec qualified as TimeSpec

main :: IO ()
main =
  defaultMain $
    testGroup
      "whorlytail-core"
      [BacklogSpec.tests, PlanSpec.tests, TimeSpec.tests]