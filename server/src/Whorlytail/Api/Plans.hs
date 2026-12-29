{-# LANGUAGE GADTs #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Plans
  ( PlanCommand (..),
    SomePlanCommand (..),
    PlanQuery (..),
    PlanListing (..),
    SomePlanQuery (..),
    parsePlanCommand,
    parsePlanQuery,
    commitPlanCommand,
    runPlanQuery,
    encodePlanCommandResult,
    planListings,
  )
where

import Control.Monad.Trans.Class (lift)
import Control.Monad.Trans.Except (except)
import Data.Aeson (Object, Value (..))
import Data.Aeson.Types (Parser)
import Data.Int (Int64)
import Data.Text (Text)
import Database.SQLite.Simple (Connection)
import Whorlytail.Accounts.Db
  ( AccountsDb,
    WorkingResult (..),
    WriteEffect (..),
    clearPlanAccentOn,
    commitWorkingCommand,
    createPlanOn,
    deletePlanOn,
    listPlansAt,
    renamePlanOn,
    setPlanAccentOn,
    setPlanTimeZoneOn,
  )
import Whorlytail.Accounts.Session (Session, sessionAccount, sessionTimeZone)
import Whorlytail.Accounts.Types
import Whorlytail.Api.Conditional (workingDataFields)
import Whorlytail.Api.Errors (ApiError (..))
import Whorlytail.Api.RejectionName
  ( clearPlanAccentRejectionName,
    clearPlanTimeZoneRejectionName,
    deletePlanRejectionName,
    setPlanAccentRejectionName,
    createPlanRejectionName,
    renamePlanRejectionName,
    setPlanTimeZoneRejectionName,
  )
import Whorlytail.Api.Uri (UriContext, UriRejection, parsePlanUri, renderPlanUri)
import Whorlytail.Json (IdParser, encodeAccepted, encodeOutcome)
import Whorlytail.PlanAccent (PlanAccent)
import Whorlytail.Tenant.Db (removeDeletedPlans)
import Whorlytail.Time.Zone (ZoneName, effectiveZone, parseZoneName, renderZoneName)
import Whorlytail.Wire.Plans
  ( WirePlanAccent (..),
    WirePlanCommand (..),
    WirePlanListing (..),
    WirePlanQuery (..),
    parseWirePlanCommand,
    parseWirePlanQuery,
  )
import Whorlytail.Wire.Rejection (encodeRejectionName)

data PlanCommand r where
  CreatePlan :: PlanId -> PlanName -> PlanCommand (Either CreatePlanRejection ())
  RenamePlan :: PlanId -> PlanName -> PlanCommand (Either RenamePlanRejection ())
  SetPlanTimeZone :: PlanId -> RequestedZone -> PlanCommand (Either SetPlanTimeZoneRejection ())
  ClearPlanTimeZone :: PlanId -> PlanCommand (Either ClearPlanTimeZoneRejection ())
  SetPlanAccent :: PlanId -> PlanAccent -> PlanCommand (Either SetPlanAccentRejection ())
  ClearPlanAccent :: PlanId -> PlanCommand (Either ClearPlanAccentRejection ())
  DeletePlan :: PlanId -> PlanCommand (Either DeletePlanRejection ())

data SomePlanCommand where
  SomePlanCommand :: PlanCommand r -> SomePlanCommand

-- A plan as listed: its own zone override, and the zone new dates in it start in
data PlanListing = PlanListing
  { listedSummary :: PlanSummary,
    listedEffectiveZone :: ZoneName
  }

data PlanQuery r where
  ListPlans :: PlanQuery [PlanListing]

data SomePlanQuery where
  SomePlanQuery :: PlanQuery r -> SomePlanQuery

parsePlanCommand :: UriContext -> Object -> IdParser UriRejection SomePlanCommand
parsePlanCommand context fields = do
  wire <- lift (parseWirePlanCommand workingDataFields fields)
  fromWireCommand context wire

fromWireCommand :: UriContext -> WirePlanCommand -> IdParser UriRejection SomePlanCommand
fromWireCommand context = \case
  WireCreatePlan planText name -> do
    plan <- except (parsePlanUri context planText)
    pure (SomePlanCommand (CreatePlan plan (PlanName name)))
  WireRenamePlan planText name -> do
    plan <- except (parsePlanUri context planText)
    pure (SomePlanCommand (RenamePlan plan (PlanName name)))
  WireSetPlanTimeZone planText zone -> do
    plan <- except (parsePlanUri context planText)
    pure (SomePlanCommand (SetPlanTimeZone plan (RequestedZone zone)))
  WireClearPlanTimeZone planText -> do
    plan <- except (parsePlanUri context planText)
    pure (SomePlanCommand (ClearPlanTimeZone plan))
  WireSetPlanAccent planText (WirePlanAccent accent) -> do
    plan <- except (parsePlanUri context planText)
    pure (SomePlanCommand (SetPlanAccent plan accent))
  WireClearPlanAccent planText -> do
    plan <- except (parsePlanUri context planText)
    pure (SomePlanCommand (ClearPlanAccent plan))
  WireDeletePlan planText -> do
    plan <- except (parsePlanUri context planText)
    pure (SomePlanCommand (DeletePlan plan))

parsePlanQuery :: Object -> Parser SomePlanQuery
parsePlanQuery fields = fromWireQuery <$> parseWirePlanQuery ["version"] fields

fromWireQuery :: WirePlanQuery -> SomePlanQuery
fromWireQuery WireListPlans = SomePlanQuery ListPlans

commitPlanCommand :: AccountsDb -> FilePath -> AccountId -> Text -> Int64 -> PlanCommand r -> IO (WorkingResult ApiError)
commitPlanCommand db tenantsDir account key expected command = do
  committed <- commitWorkingCommand db account key expected (\conn -> runPlanOn conn account command)
  case committed of
    WorkingDone _ -> removeDeletedPlans db tenantsDir account
    _ -> pure ()
  pure committed

-- Runs inside the account transaction that checks the key and the revision.
runPlanOn :: Connection -> AccountId -> PlanCommand r -> IO (Either ApiError WriteEffect)
runPlanOn conn account command = case command of
  CreatePlan plan name -> mapWrite CreatePlanRefused <$> createPlanOn conn account plan name
  RenamePlan plan name -> mapWrite RenamePlanRefused <$> renamePlanOn conn account plan name
  SetPlanTimeZone plan (RequestedZone requested) -> case parseZoneName requested of
    Left _ -> pure (Left (SetPlanTimeZoneRefused PlanTimeZoneInvalid))
    Right zone -> do
      found <- setPlanTimeZoneOn conn account plan (Just zone)
      pure (if found then Right WriteChanged else Left (SetPlanTimeZoneRefused PlanTimeZoneUnknownPlan))
  ClearPlanTimeZone plan -> do
    found <- setPlanTimeZoneOn conn account plan Nothing
    pure (if found then Right WriteChanged else Left (ClearPlanTimeZoneRefused ClearPlanTimeZoneUnknownPlan))
  SetPlanAccent plan accent -> mapWrite SetPlanAccentRefused <$> setPlanAccentOn conn account plan accent
  ClearPlanAccent plan -> mapWrite ClearPlanAccentRefused <$> clearPlanAccentOn conn account plan
  DeletePlan plan -> mapWrite DeletePlanRefused <$> deletePlanOn conn account plan

mapWrite :: (rejection -> ApiError) -> Either rejection WriteEffect -> Either ApiError WriteEffect
mapWrite tag = either (Left . tag) Right

runPlanQuery :: AccountsDb -> Session -> PlanQuery r -> IO (Int64, r)
runPlanQuery db session query = case query of
  ListPlans -> do
    (revision, plans) <- listPlansAt db (sessionAccount session)
    pure (revision, map listing plans)
    where
      listing summary = PlanListing summary (effectiveZone (sessionTimeZone session) [summaryTimeZone summary])

encodePlanCommandResult :: PlanCommand r -> r -> Value
encodePlanCommandResult command = case command of
  CreatePlan {} -> encodeOutcome (encodeRejectionName . createPlanRejectionName) encodeAccepted
  RenamePlan {} -> encodeOutcome (encodeRejectionName . renamePlanRejectionName) encodeAccepted
  SetPlanTimeZone {} -> encodeOutcome (encodeRejectionName . setPlanTimeZoneRejectionName) encodeAccepted
  ClearPlanTimeZone {} -> encodeOutcome (encodeRejectionName . clearPlanTimeZoneRejectionName) encodeAccepted
  SetPlanAccent {} -> encodeOutcome (encodeRejectionName . setPlanAccentRejectionName) encodeAccepted
  ClearPlanAccent {} -> encodeOutcome (encodeRejectionName . clearPlanAccentRejectionName) encodeAccepted
  DeletePlan {} -> encodeOutcome (encodeRejectionName . deletePlanRejectionName) encodeAccepted

planListings :: UriContext -> PlanQuery r -> r -> [WirePlanListing]
planListings context query = case query of
  ListPlans -> map toWireListing
  where
    toWireListing (PlanListing (PlanSummary plan (PlanName name) createdAt override accent) effective) =
      WirePlanListing
        { wireListedPlan = renderPlanUri context plan,
          wireListedName = name,
          wireListedCreatedAt = createdAt,
          wireListedTimeZone = fmap renderZoneName override,
          wireListedEffectiveTimeZone = renderZoneName effective,
          wireListedAccent = fmap WirePlanAccent accent
        }
