module Main (main) where

import Test.Tasty (defaultMain, testGroup)
import Whorlytail.AccountRulesSpec qualified as AccountRulesSpec
import Whorlytail.AccountsMigrationsSpec qualified as AccountsMigrationsSpec
import Whorlytail.BacklogCommandSpec qualified as BacklogCommandSpec
import Whorlytail.ClientAddressSpec qualified as ClientAddressSpec
import Whorlytail.CommandVectorsSpec qualified as CommandVectorsSpec
import Whorlytail.ConfigSpec qualified as ConfigSpec
import Whorlytail.CookieSessionSpec qualified as CookieSessionSpec
import Whorlytail.CorsSpec qualified as CorsSpec
import Whorlytail.DeleteAccountSpec qualified as DeleteAccountSpec
import Whorlytail.ErrorsSpec qualified as ErrorsSpec
import Whorlytail.GateSpec qualified as GateSpec
import Whorlytail.HttpSpec qualified as HttpSpec
import Whorlytail.JsonSpec qualified as JsonSpec
import Whorlytail.LoginHardeningSpec qualified as LoginHardeningSpec
import Whorlytail.MailSpec qualified as MailSpec
import Whorlytail.PlansSpec qualified as PlansSpec
import Whorlytail.RateLimitSpec qualified as RateLimitSpec
import Whorlytail.RefusalsSpec qualified as RefusalsSpec
import Whorlytail.ResetPasswordSpec qualified as ResetPasswordSpec
import Whorlytail.SessionPolicySpec qualified as SessionPolicySpec
import Whorlytail.SessionsSpec qualified as SessionsSpec
import Whorlytail.Tenant.BacklogStoreSpec qualified as BacklogStoreSpec
import Whorlytail.UriSpec qualified as UriSpec
import Whorlytail.UserPasswordResetSpec qualified as UserPasswordResetSpec
import Whorlytail.WireSpec qualified as WireSpec

main :: IO ()
main =
  defaultMain $
    testGroup
      "whorlytail-server"
      [ AccountRulesSpec.tests,
        AccountsMigrationsSpec.tests,
        BacklogCommandSpec.tests,
        ClientAddressSpec.tests,
        CommandVectorsSpec.tests,
        ConfigSpec.tests,
        CookieSessionSpec.tests,
        GateSpec.tests,
        LoginHardeningSpec.tests,
        MailSpec.tests,
        RateLimitSpec.tests,
        RefusalsSpec.tests,
        CorsSpec.tests,
        DeleteAccountSpec.tests,
        ResetPasswordSpec.tests,
        UserPasswordResetSpec.tests,
        ErrorsSpec.tests,
        JsonSpec.tests,
        BacklogStoreSpec.tests,
        PlansSpec.tests,
        SessionPolicySpec.tests,
        SessionsSpec.tests,
        UriSpec.tests,
        WireSpec.tests,
        HttpSpec.tests
      ]
