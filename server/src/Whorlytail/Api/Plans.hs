{-# LANGUAGE GADTs #-}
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
    encodePlanQueryResult,
  )
where

import Control.Monad.Trans.Class (lift)
import Control.Monad.Trans.Except (except)
import Data.Aeson (Object, Value, object, toJSON, (.:), (.=))
import Data.Aeson.Types (Parser)
import Data.Int (Int64)
import Data.Text (Text)
import Database.SQLite.Simple (Connection)
import Whorlytail.Accounts.Db
  ( AccountsDb,
    WriteEffect (..),
    createPlan,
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
import Whorlytail.Api.Uri (UriContext, UriRejection, parsePlanUri, renderPlanUri)
import Whorlytail.Json (IdParser, encodeAccepted, encodeOutcome, unexpectedFields)
import Whorlytail.Time.Zone (ZoneName, effectiveZone, parseZoneName, renderZoneName)

data PlanCommand r where
  CreatePlan :: PlanId -> PlanName -> PlanCommand (Either CreatePlanRejection ())
  RenamePlan :: PlanId -> PlanName -> PlanCommand (Either RenamePlanRejection ())
  SetPlanTimeZone :: PlanId -> RequestedZone -> PlanCommand (Either SetPlanTimeZoneRejection ())
  ClearPlanTimeZone :: PlanId -> PlanCommand (Either ClearPlanTimeZoneRejection ())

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
  tag <- lift (fields .: "command")
  lift (planCommandFields tag fields)
  plan <- lift (fields .: "plan") >>= except . parsePlanUri context
  let name = lift (PlanName <$> fields .: "name")
      zone = lift (RequestedZone <$> fields .: "timeZone")
  case tag :: Text of
    "createPlan" -> SomePlanCommand . CreatePlan plan <$> name
    "renamePlan" -> SomePlanCommand . RenamePlan plan <$> name
    "setPlanTimeZone" -> SomePlanCommand . SetPlanTimeZone plan <$> zone
    "clearPlanTimeZone" -> pure (SomePlanCommand (ClearPlanTimeZone plan))
    unknown -> lift (fail ("unknown plan command " <> show unknown))

planCommandFields :: Text -> Object -> Parser ()
planCommandFields tag = case tag of
  "createPlan" -> unexpectedFields (["command", "plan", "name"] <> workingDataFields)
  "renamePlan" -> unexpectedFields (["command", "plan", "name"] <> workingDataFields)
  "setPlanTimeZone" -> unexpectedFields (["command", "plan", "timeZone"] <> workingDataFields)
  "clearPlanTimeZone" -> unexpectedFields (["command", "plan"] <> workingDataFields)
  _ -> const (pure ())

parsePlanQuery :: Object -> Parser SomePlanQuery
parsePlanQuery fields = do
  unexpectedFields ["query", "version"] fields
  tag <- fields .: "query"
  case tag :: Text of
    "listPlans" -> pure (SomePlanQuery ListPlans)
    unknown -> fail ("unknown plan query " <> show unknown)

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
  CreatePlan {} -> encodeOutcome (\PlanIdTaken -> "planIdTaken") encodeAccepted
  RenamePlan {} -> encodeOutcome (\UnknownPlan -> "unknownPlan") encodeAccepted
  SetPlanTimeZone {} -> encodeOutcome encodeSetPlanTimeZoneRejection encodeAccepted
  ClearPlanTimeZone {} -> encodeOutcome (\ClearPlanTimeZoneUnknownPlan -> "unknownPlan") encodeAccepted

encodeSetPlanTimeZoneRejection :: SetPlanTimeZoneRejection -> Value
encodeSetPlanTimeZoneRejection PlanTimeZoneInvalid = "timeZoneInvalid"
encodeSetPlanTimeZoneRejection PlanTimeZoneUnknownPlan = "unknownPlan"

encodePlanQueryResult :: UriContext -> PlanQuery r -> r -> Value
encodePlanQueryResult context query = case query of
  ListPlans -> toJSON . map summary
  where
    summary (PlanListing (PlanSummary plan (PlanName name) createdAt override) effective) =
      object
        [ "plan" .= renderPlanUri context plan,
          "name" .= name,
          "createdAt" .= createdAt,
          "timeZone" .= fmap renderZoneName override,
          "effectiveTimeZone" .= renderZoneName effective
        ]
