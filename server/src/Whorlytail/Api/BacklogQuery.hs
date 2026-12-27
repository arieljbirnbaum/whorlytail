{-# LANGUAGE GADTs #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.BacklogQuery
  ( BacklogQuery (..),
    SomeBacklogQuery (..),
    runQuery,
    answerQuery,
    parseBacklogQuery,
  )
where

import Data.Aeson (Object, Value (..))
import Data.Aeson.Types (Parser)
import Data.Int (Int64)
import Data.Map.Strict (Map)
import Data.Set (Set)
import Whorlytail.Api.Conditional (readResponse)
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

answerQuery :: PlanIds e -> Maybe Int64 -> Int64 -> BacklogQuery r -> r -> Value
answerQuery ids requested current query result = case query of
  Goals -> readResponse requested current (goalRows (planGoalIds ids) result)
  Blocks -> readResponse requested current (blockRows (planGoalIds ids) result)
  Parents -> readResponse requested current (parentRows (planGoalIds ids) result)
  Tracks -> readResponse requested current (trackRows ids result)
  Schedule -> readResponse requested current (scheduleRows ids result)
  Dues -> readResponse requested current (dueRows ids result)
  Snapshot -> readResponse requested current (planSnapshot ids result)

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
