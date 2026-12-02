{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Plans
  ( PlanCommand (..),
    SomePlanCommand (..),
    PlanQuery (..),
    SomePlanQuery (..),
    parsePlanCommand,
    parsePlanQuery,
    runPlanCommand,
    runPlanQuery,
    encodePlanCommandResult,
    encodePlanQueryResult,
  )
where

import Control.Monad.Trans.Class (lift)
import Control.Monad.Trans.Except (except)
import Data.Aeson (Object, Value, object, toJSON, (.:), (.=))
import Data.Aeson.Types (Parser)
import Data.Text (Text)
import Whorlytail.Accounts.Db (AccountsDb, createPlan, listPlans, renamePlan)
import Whorlytail.Accounts.Session (Session, sessionAccount)
import Whorlytail.Accounts.Types
import Whorlytail.Api.Uri (UriContext, UriRejection, parsePlanUri, renderPlanUri)
import Whorlytail.Json (IdParser, encodeAccepted, encodeOutcome)

data PlanCommand r where
  CreatePlan :: PlanId -> PlanName -> PlanCommand (Either CreatePlanRejection ())
  RenamePlan :: PlanId -> PlanName -> PlanCommand (Either RenamePlanRejection ())

data SomePlanCommand where
  SomePlanCommand :: PlanCommand r -> SomePlanCommand

data PlanQuery r where
  ListPlans :: PlanQuery [PlanSummary]

data SomePlanQuery where
  SomePlanQuery :: PlanQuery r -> SomePlanQuery

parsePlanCommand :: UriContext -> Object -> IdParser UriRejection SomePlanCommand
parsePlanCommand context fields = do
  tag <- lift (fields .: "command")
  plan <- lift (fields .: "plan") >>= except . parsePlanUri context
  name <- lift (PlanName <$> fields .: "name")
  case tag :: Text of
    "createPlan" -> pure (SomePlanCommand (CreatePlan plan name))
    "renamePlan" -> pure (SomePlanCommand (RenamePlan plan name))
    unknown -> lift (fail ("unknown plan command " <> show unknown))

parsePlanQuery :: Object -> Parser SomePlanQuery
parsePlanQuery fields = do
  tag <- fields .: "query"
  case tag :: Text of
    "listPlans" -> pure (SomePlanQuery ListPlans)
    unknown -> fail ("unknown plan query " <> show unknown)

runPlanCommand :: AccountsDb -> Session -> PlanCommand r -> IO r
runPlanCommand db session command = case command of
  CreatePlan plan name -> createPlan db (sessionAccount session) plan name
  RenamePlan plan name -> renamePlan db (sessionAccount session) plan name

runPlanQuery :: AccountsDb -> Session -> PlanQuery r -> IO r
runPlanQuery db session query = case query of
  ListPlans -> listPlans db (sessionAccount session)

encodePlanCommandResult :: PlanCommand r -> r -> Value
encodePlanCommandResult command = case command of
  CreatePlan {} -> encodeOutcome (\PlanIdTaken -> "planIdTaken") encodeAccepted
  RenamePlan {} -> encodeOutcome (\UnknownPlan -> "unknownPlan") encodeAccepted

encodePlanQueryResult :: UriContext -> PlanQuery r -> r -> Value
encodePlanQueryResult context query = case query of
  ListPlans -> toJSON . map summary
  where
    summary (PlanSummary plan (PlanName name) createdAt) =
      object ["plan" .= renderPlanUri context plan, "name" .= name, "createdAt" .= createdAt]
