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
import Whorlytail.Json
import Whorlytail.Backlog (GoalPayload, GoalId, GoalStatus, Backlog, blocks, finishedWithUnfinishedChild, goals, nextGoals, parents)

data BacklogQuery r where
  Goals :: BacklogQuery (Map GoalId (GoalPayload, GoalStatus))
  Blocks :: BacklogQuery (Map GoalId (Set GoalId))
  Parents :: BacklogQuery (Map GoalId GoalId)
  NextGoals :: BacklogQuery (Set GoalId)
  FinishedWithUnfinishedChild :: BacklogQuery (Set GoalId)

data SomeBacklogQuery where
  SomeBacklogQuery :: BacklogQuery r -> SomeBacklogQuery

runQuery :: BacklogQuery r -> Backlog -> r
runQuery query = case query of
  Goals -> goals
  Blocks -> blocks
  Parents -> parents
  NextGoals -> nextGoals
  FinishedWithUnfinishedChild -> finishedWithUnfinishedChild

encodeQueryResult :: GoalIds e -> BacklogQuery r -> r -> Value
encodeQueryResult ids query = case query of
  Goals -> encodeGoals ids
  Blocks -> encodeBlocks ids
  Parents -> encodeParents ids
  NextGoals -> encodeGoalSet ids
  FinishedWithUnfinishedChild -> encodeGoalSet ids

parseBacklogQuery :: Object -> Parser SomeBacklogQuery
parseBacklogQuery fields = do
  tag <- fields .: "query"
  case tag :: Text of
    "goals" -> pure (SomeBacklogQuery Goals)
    "blocks" -> pure (SomeBacklogQuery Blocks)
    "parents" -> pure (SomeBacklogQuery Parents)
    "nextGoals" -> pure (SomeBacklogQuery NextGoals)
    "finishedWithUnfinishedChild" -> pure (SomeBacklogQuery FinishedWithUnfinishedChild)
    unknown -> fail ("unknown query " <> show unknown)
