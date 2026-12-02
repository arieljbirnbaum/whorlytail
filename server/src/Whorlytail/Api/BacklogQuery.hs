{-# LANGUAGE GADTs #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.BacklogQuery
  ( BacklogQuery (..),
    SomeBacklogQuery (..),
    runQuery,
    encodeQueryResult,
  )
where

import Data.Aeson (FromJSON (..), Value, withObject, (.:))
import Data.Map.Strict (Map)
import Data.Set (Set)
import Data.Text (Text)
import Whorlytail.Json
import Whorlytail.Backlog (GoalPayload, GoalId, GoalStatus, Backlog, blocks, goals, nextGoals, parents)

data BacklogQuery r where
  Goals :: BacklogQuery (Map GoalId (GoalPayload, GoalStatus))
  Blocks :: BacklogQuery (Map GoalId (Set GoalId))
  Parents :: BacklogQuery (Map GoalId GoalId)
  NextGoals :: BacklogQuery (Set GoalId)

data SomeBacklogQuery where
  SomeBacklogQuery :: BacklogQuery r -> SomeBacklogQuery

runQuery :: BacklogQuery r -> Backlog -> r
runQuery query = case query of
  Goals -> goals
  Blocks -> blocks
  Parents -> parents
  NextGoals -> nextGoals

encodeQueryResult :: BacklogQuery r -> r -> Value
encodeQueryResult query = case query of
  Goals -> encodeGoals
  Blocks -> encodeBlocks
  Parents -> encodeParents
  NextGoals -> encodeGoalSet

instance FromJSON SomeBacklogQuery where
  parseJSON = withObject "BacklogQuery" $ \fields -> do
    tag <- fields .: "query"
    case tag :: Text of
      "goals" -> pure (SomeBacklogQuery Goals)
      "blocks" -> pure (SomeBacklogQuery Blocks)
      "parents" -> pure (SomeBacklogQuery Parents)
      "nextGoals" -> pure (SomeBacklogQuery NextGoals)
      unknown -> fail ("unknown query " <> show unknown)
