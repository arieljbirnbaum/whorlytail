module Main (main) where

import Test.Tasty (defaultMain, testGroup)
import Whorlytail.AccountsMigrationsSpec qualified as AccountsMigrationsSpec
import Whorlytail.BacklogCommandSpec qualified as BacklogCommandSpec
import Whorlytail.ConfigSpec qualified as ConfigSpec
import Whorlytail.CorsSpec qualified as CorsSpec
import Whorlytail.ErrorsSpec qualified as ErrorsSpec
import Whorlytail.HttpSpec qualified as HttpSpec
import Whorlytail.JsonSpec qualified as JsonSpec
import Whorlytail.PlansSpec qualified as PlansSpec
import Whorlytail.SessionPolicySpec qualified as SessionPolicySpec
import Whorlytail.SessionsSpec qualified as SessionsSpec
import Whorlytail.Tenant.BacklogStoreSpec qualified as BacklogStoreSpec
import Whorlytail.UriSpec qualified as UriSpec

main :: IO ()
main =
  defaultMain $
    testGroup
      "whorlytail-server"
      [ AccountsMigrationsSpec.tests,
        BacklogCommandSpec.tests,
        ConfigSpec.tests,
        CorsSpec.tests,
        ErrorsSpec.tests,
        JsonSpec.tests,
        BacklogStoreSpec.tests,
        PlansSpec.tests,
        SessionPolicySpec.tests,
        SessionsSpec.tests,
        UriSpec.tests,
        HttpSpec.tests
      ]
