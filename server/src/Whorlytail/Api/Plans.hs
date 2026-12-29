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
    runPlanCommand,
    runPlanOn,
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
import Database.SQLite.Simple (Connection)
import Whorlytail.Accounts.Db
  ( AccountsDb,
    WriteEffect (..),
    createPlan,
    deletePlan,
    deletePlanOn,
    setPlanAccent,
    setPlanAccentOn,
    createPlanOn,
    listPlansAt,
    renamePlan,
    renamePlanOn,
    setPlanTimeZone,
    setPlanTimeZoneOn,
  )
import Whorlytail.Accounts.Session (Session, sessionAccount, sessionTimeZone)
import Whorlytail.Accounts.Types
import Whorlytail.Api.Conditional (workingDataFields)
import Whorlytail.Api.Errors (ApiError (..))
import Whorlytail.Api.RejectionName
  ( clearPlanTimeZoneRejectionName,
    createPlanRejectionName,
    renamePlanRejectionName,
    setPlanTimeZoneRejectionName,
  )
import Whorlytail.Api.Uri (UriContext, UriRejection, parsePlanUri, renderPlanUri)
import Whorlytail.Json (IdParser, encodeAccepted, encodeOutcome)
import Whorlytail.PlanAccent (PlanAccent)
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
  SetPlanAccent :: PlanId -> PlanAccent -> PlanCommand (Either RenamePlanRejection ())
  ClearPlanAccent :: PlanId -> PlanCommand (Either RenamePlanRejection ())
  DeletePlan :: PlanId -> PlanCommand (Either RenamePlanRejection ())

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

runPlanCommand :: AccountsDb -> Session -> PlanCommand r -> IO r
runPlanCommand db session command = case command of
  CreatePlan plan name -> createPlan db (sessionAccount session) plan name
  RenamePlan plan name -> renamePlan db (sessionAccount session) plan name
  SetPlanTimeZone plan (RequestedZone requested) -> case parseZoneName requested of
    Left _ -> pure (Left PlanTimeZoneInvalid)
    Right zone -> do
      found <- setPlanTimeZone db (sessionAccount session) plan (Just zone)
      pure (if found then Right () else Left PlanTimeZoneUnknownPlan)
  ClearPlanTimeZone plan -> do
    found <- setPlanTimeZone db (sessionAccount session) plan Nothing
    pure (if found then Right () else Left ClearPlanTimeZoneUnknownPlan)
  SetPlanAccent plan accent -> setPlanAccent db (sessionAccount session) plan (Just accent)
  ClearPlanAccent plan -> setPlanAccent db (sessionAccount session) plan Nothing
  DeletePlan plan -> deletePlan db (sessionAccount session) plan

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
  SetPlanAccent plan accent -> mapWrite RenamePlanRefused <$> setPlanAccentOn conn account plan (Just accent)
  ClearPlanAccent plan -> mapWrite RenamePlanRefused <$> setPlanAccentOn conn account plan Nothing
  DeletePlan plan -> mapWrite RenamePlanRefused <$> deletePlanOn conn account plan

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
  SetPlanAccent {} -> encodeOutcome (encodeRejectionName . renamePlanRejectionName) encodeAccepted
  ClearPlanAccent {} -> encodeOutcome (encodeRejectionName . renamePlanRejectionName) encodeAccepted
  DeletePlan {} -> encodeOutcome (encodeRejectionName . renamePlanRejectionName) encodeAccepted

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
