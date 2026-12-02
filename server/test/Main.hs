module Main (main) where

import Test.Tasty (defaultMain, testGroup)
import Whorlytail.CommandSpec qualified as CommandSpec
import Whorlytail.JsonSpec qualified as JsonSpec
import Whorlytail.Tenant.PlanStoreSpec qualified as PlanStoreSpec

main :: IO ()
main = defaultMain $ testGroup "whorlytail-server" [CommandSpec.tests, JsonSpec.tests, PlanStoreSpec.tests]
