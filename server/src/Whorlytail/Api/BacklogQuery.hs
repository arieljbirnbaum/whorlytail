{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.BacklogQuery
  ( BacklogQuery (..),
    SomeBacklogQuery (..),
    runQuery,
    encodeQueryResult,
    parseBacklogQuery,
  )
where

import Data.Aeson (Object, Value, (.:))
import Data.Aeson.Types (Parser)
import Data.Map.Strict (Map)
import Data.Set (Set)
import Data.Text (Text)
import Whorlytail.Backlog (GoalId, GoalPayload, GoalStatus, blocks, goals, parents)
import Whorlytail.Json
import Whorlytail.Plan (Plan, planBacklog)

data BacklogQuery r where
  Goals :: BacklogQuery (Map GoalId (GoalPayload, GoalStatus))
  Blocks :: BacklogQuery (Map GoalId (Set GoalId))
  Parents :: BacklogQuery (Map GoalId GoalId)
  Tracks :: BacklogQuery Plan
  Schedule :: BacklogQuery Plan
  Dues :: BacklogQuery Plan

data SomeBacklogQuery where
  SomeBacklogQuery :: BacklogQuery r -> SomeBacklogQuery

runQuery :: BacklogQuery r -> Plan -> r
runQuery query plan = case query of
  Goals -> goals (planBacklog plan)
  Blocks -> blocks (planBacklog plan)
  Parents -> parents (planBacklog plan)
  Tracks -> plan
  Schedule -> plan
  Dues -> plan

encodeQueryResult :: PlanIds e -> BacklogQuery r -> r -> Value
encodeQueryResult ids query = case query of
  Goals -> encodeGoals (planGoalIds ids)
  Blocks -> encodeBlocks (planGoalIds ids)
  Parents -> encodeParents (planGoalIds ids)
  Tracks -> encodeTracks ids
  Schedule -> encodeSchedule ids
  Dues -> encodeDues ids

parseBacklogQuery :: Object -> Parser SomeBacklogQuery
parseBacklogQuery fields = do
  unexpectedFields ["plan", "query", "version"] fields
  tag <- fields .: "query"
  case tag :: Text of
    "goals" -> pure (SomeBacklogQuery Goals)
    "blocks" -> pure (SomeBacklogQuery Blocks)
    "parents" -> pure (SomeBacklogQuery Parents)
    "tracks" -> pure (SomeBacklogQuery Tracks)
    "schedule" -> pure (SomeBacklogQuery Schedule)
    "dues" -> pure (SomeBacklogQuery Dues)
    unknown -> fail ("unknown query " <> show unknown)
