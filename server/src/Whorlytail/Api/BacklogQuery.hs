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
import Whorlytail.Backlog (GoalPayload, GoalId, GoalStatus, Backlog, blocks, goals, parents)

data BacklogQuery r where
  Goals :: BacklogQuery (Map GoalId (GoalPayload, GoalStatus))
  Blocks :: BacklogQuery (Map GoalId (Set GoalId))
  Parents :: BacklogQuery (Map GoalId GoalId)

data SomeBacklogQuery where
  SomeBacklogQuery :: BacklogQuery r -> SomeBacklogQuery

runQuery :: BacklogQuery r -> Backlog -> r
runQuery query = case query of
  Goals -> goals
  Blocks -> blocks
  Parents -> parents

encodeQueryResult :: GoalIds e -> BacklogQuery r -> r -> Value
encodeQueryResult ids query = case query of
  Goals -> encodeGoals ids
  Blocks -> encodeBlocks ids
  Parents -> encodeParents ids

parseBacklogQuery :: Object -> Parser SomeBacklogQuery
parseBacklogQuery fields = do
  unexpectedFields ["plan", "query", "version"] fields
  tag <- fields .: "query"
  case tag :: Text of
    "goals" -> pure (SomeBacklogQuery Goals)
    "blocks" -> pure (SomeBacklogQuery Blocks)
    "parents" -> pure (SomeBacklogQuery Parents)
    unknown -> fail ("unknown query " <> show unknown)
