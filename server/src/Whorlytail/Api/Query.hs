{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Query
  ( Query (..),
    SomeQuery (..),
    runQuery,
    encodeQueryResult,
  )
where

import Data.Aeson (FromJSON (..), Value, withObject, (.:))
import Data.Map.Strict (Map)
import Data.Set (Set)
import Data.Text (Text)
import Whorlytail.Api.Json
import Whorlytail.Plan (GoalData, GoalId, GoalState, PlanState, blocks, goals, nextGoals, parents)

data Query r where
  Goals :: Query (Map GoalId (GoalData, GoalState))
  Blocks :: Query (Map GoalId (Set GoalId))
  Parents :: Query (Map GoalId GoalId)
  NextGoals :: Query (Set GoalId)

data SomeQuery where
  SomeQuery :: Query r -> SomeQuery

runQuery :: Query r -> PlanState -> r
runQuery query = case query of
  Goals -> goals
  Blocks -> blocks
  Parents -> parents
  NextGoals -> nextGoals

encodeQueryResult :: Query r -> r -> Value
encodeQueryResult query = case query of
  Goals -> encodeGoals
  Blocks -> encodeBlocks
  Parents -> encodeParents
  NextGoals -> encodeGoalSet

instance FromJSON SomeQuery where
  parseJSON = withObject "Query" $ \fields -> do
    tag <- fields .: "query"
    case tag :: Text of
      "goals" -> pure (SomeQuery Goals)
      "blocks" -> pure (SomeQuery Blocks)
      "parents" -> pure (SomeQuery Parents)
      "nextGoals" -> pure (SomeQuery NextGoals)
      unknown -> fail ("unknown query " <> show unknown)
