module Whorlytail.Tenant.PlanStore
  ( PlanStoreError (..),
    loadPlan,
    savePlan,
    modifyPlan,
  )
where

import Database.SQLite.Simple (withImmediateTransaction)
import Whorlytail.Plan (PlanState)
import Whorlytail.Tenant.Db (TenantDb, tenantConnection)

data PlanStoreError = NotYetImplemented
  deriving (Eq, Show)

loadPlan :: TenantDb -> IO (Either PlanStoreError PlanState)
loadPlan _ = pure (Left NotYetImplemented)

savePlan :: TenantDb -> PlanState -> IO (Either PlanStoreError ())
savePlan _ _ = pure (Left NotYetImplemented)

modifyPlan :: TenantDb -> (PlanState -> (r, PlanState)) -> IO (Either PlanStoreError r)
modifyPlan tenant step =
  withImmediateTransaction (tenantConnection tenant) $ do
    loaded <- loadPlan tenant
    case loaded of
      Left err -> pure (Left err)
      Right plan -> do
        let (result, plan') = step plan
        fmap (const result) <$> savePlan tenant plan'
