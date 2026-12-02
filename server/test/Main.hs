module Main (main) where

import Test.Tasty (defaultMain, testGroup)
import Whorlytail.CommandSpec qualified as CommandSpec
import Whorlytail.Tenant.PlanStoreSpec qualified as PlanStoreSpec

main :: IO ()
main = defaultMain $ testGroup "whorlytail-server" [CommandSpec.tests, PlanStoreSpec.tests]
