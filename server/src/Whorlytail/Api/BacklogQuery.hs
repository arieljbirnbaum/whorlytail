{-# LANGUAGE GADTs #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.BacklogQuery
  ( BacklogQuery (..),
    SomeBacklogQuery (..),
    runQuery,
    encodeQueryResult,
    parseBacklogQuery,
  )
where

import Data.Aeson (Object, Value (..))
import Data.Aeson.Types (Parser)
import Data.Map.Strict (Map)
import Data.Set (Set)
import Whorlytail.Backlog (GoalId, GoalPayload, GoalStatus, blocks, goals, parents)
import Whorlytail.Json
import Whorlytail.Plan (Plan, planBacklog)
import Whorlytail.Wire.Query (WireBacklogQuery (..), parseWireBacklogQuery)

data BacklogQuery r where
  Goals :: BacklogQuery (Map GoalId (GoalPayload, GoalStatus))
  Blocks :: BacklogQuery (Map GoalId (Set GoalId))
  Parents :: BacklogQuery (Map GoalId GoalId)
  Tracks :: BacklogQuery Plan
  Schedule :: BacklogQuery Plan
  Dues :: BacklogQuery Plan
  Snapshot :: BacklogQuery Plan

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
  Snapshot -> plan

encodeQueryResult :: PlanIds e -> BacklogQuery r -> r -> Value
encodeQueryResult ids query = case query of
  Goals -> encodeGoals (planGoalIds ids)
  Blocks -> encodeBlocks (planGoalIds ids)
  Parents -> encodeParents (planGoalIds ids)
  Tracks -> encodeTracks ids
  Schedule -> encodeSchedule ids
  Dues -> encodeDues ids
  Snapshot -> encodePlan ids

parseBacklogQuery :: Object -> Parser SomeBacklogQuery
parseBacklogQuery fields = fromWire <$> parseWireBacklogQuery ["plan", "version"] fields

fromWire :: WireBacklogQuery -> SomeBacklogQuery
fromWire = \case
  WireGoals -> SomeBacklogQuery Goals
  WireBlocks -> SomeBacklogQuery Blocks
  WireParents -> SomeBacklogQuery Parents
  WireTracks -> SomeBacklogQuery Tracks
  WireSchedule -> SomeBacklogQuery Schedule
  WireDues -> SomeBacklogQuery Dues
  WireSnapshot -> SomeBacklogQuery Snapshot
