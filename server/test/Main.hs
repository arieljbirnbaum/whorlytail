module Main (main) where

import Test.Tasty (defaultMain, testGroup)
import Whorlytail.BacklogCommandSpec qualified as BacklogCommandSpec
import Whorlytail.JsonSpec qualified as JsonSpec
import Whorlytail.Tenant.BacklogStoreSpec qualified as BacklogStoreSpec

main :: IO ()
main = defaultMain $ testGroup "whorlytail-server" [BacklogCommandSpec.tests, JsonSpec.tests, BacklogStoreSpec.tests]
