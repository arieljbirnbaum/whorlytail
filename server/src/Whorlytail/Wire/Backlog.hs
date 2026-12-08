{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE OverloadedStrings #-}
{-# LANGUAGE TypeApplications #-}

-- | Backlog wire shapes owned by autodocodec. Domain id resolution stays in 'Whorlytail.Json'.
--
-- Codecs for core 'GoalStatus' / 'GoalPayload' are named values here, not orphan
-- instances: the types live in whorlytail-core, which does not depend on autodocodec.
module Whorlytail.Wire.Backlog
  ( WireDependencyEdge (..),
    WireParentEdge (..),
    WireGoal (..),
    WireBacklog (..),
    dependencyEdgeKeys,
    parentEdgeKeys,
    wireGoalKeys,
    wireBacklogKeys,
    wireDependencyEdgeCodec,
    wireParentEdgeCodec,
    wireGoalCodec,
    wireBacklogCodec,
    goalStatusCodec,
    goalPayloadCodec,
    goalPayloadObjectCodec,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    HasObjectCodec (..),
    JSONCodec,
    JSONObjectCodec,
    object,
    requiredField,
    requiredFieldWith,
    stringConstCodec,
    (.=),
  )
import Data.Aeson (FromJSON (..), Key, ToJSON (..), withObject, (.:))
import Data.List.NonEmpty (NonEmpty ((:|)))
import Data.Text (Text)
import Whorlytail.Backlog (GoalPayload (..), GoalStatus (..))
import Whorlytail.Wire (parseJSONClosedViaCodec, unexpectedFields)

-- | Wire form of a dependency edge; endpoints are opaque strings until 'GoalIds' resolve them.
data WireDependencyEdge = WireDependencyEdge
  { wireBlocker :: Text,
    wireBlocked :: Text
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireDependencyEdge

dependencyEdgeKeys :: [Key]
dependencyEdgeKeys = ["blocker", "blocked"]

wireDependencyEdgeCodec :: JSONCodec WireDependencyEdge
wireDependencyEdgeCodec = codec

instance HasCodec WireDependencyEdge where
  codec = object "DependencyEdge" objectCodec

instance HasObjectCodec WireDependencyEdge where
  objectCodec =
    WireDependencyEdge
      <$> requiredField "blocker" "Goal that must be finished first" .= wireBlocker
      <*> requiredField "blocked" "Goal waiting on the blocker" .= wireBlocked

instance FromJSON WireDependencyEdge where
  parseJSON = parseJSONClosedViaCodec dependencyEdgeKeys

data WireParentEdge = WireParentEdge
  { wireChild :: Text,
    wireParent :: Text
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireParentEdge

parentEdgeKeys :: [Key]
parentEdgeKeys = ["child", "parent"]

wireParentEdgeCodec :: JSONCodec WireParentEdge
wireParentEdgeCodec = codec

instance HasCodec WireParentEdge where
  codec = object "ParentEdge" objectCodec

instance HasObjectCodec WireParentEdge where
  objectCodec =
    WireParentEdge
      <$> requiredField "child" "Child goal" .= wireChild
      <*> requiredField "parent" "Parent goal" .= wireParent

instance FromJSON WireParentEdge where
  parseJSON = parseJSONClosedViaCodec parentEdgeKeys

goalStatusCodec :: JSONCodec GoalStatus
goalStatusCodec =
  stringConstCodec $
    (NeedsAction, "needsAction")
      :| [ (InProgress, "inProgress"),
           (Completed, "completed"),
           (Cancelled, "cancelled")
         ]

goalPayloadObjectCodec :: JSONObjectCodec GoalPayload
goalPayloadObjectCodec =
  GoalPayload
    <$> requiredField "title" "Goal title" .= title
    <*> requiredField "description" "Goal description" .= description

goalPayloadCodec :: JSONCodec GoalPayload
goalPayloadCodec = object "GoalPayload" goalPayloadObjectCodec

data WireGoal = WireGoal
  { wireGoal :: Text,
    wireGoalPayload :: GoalPayload,
    wireGoalState :: GoalStatus
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireGoal

wireGoalKeys :: [Key]
wireGoalKeys = ["goal", "title", "description", "state"]

wireGoalCodec :: JSONCodec WireGoal
wireGoalCodec = codec

instance HasCodec WireGoal where
  codec = object "Goal" objectCodec

instance HasObjectCodec WireGoal where
  objectCodec =
    WireGoal
      <$> requiredField "goal" "Goal id" .= wireGoal
      <*> goalPayloadObjectCodec .= wireGoalPayload
      <*> requiredFieldWith "state" goalStatusCodec "Goal status" .= wireGoalState

instance FromJSON WireGoal where
  parseJSON = parseJSONClosedViaCodec wireGoalKeys

data WireBacklog = WireBacklog
  { wireGoals :: [WireGoal],
    wireBlocks :: [WireDependencyEdge],
    wireParents :: [WireParentEdge]
  }
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireBacklog

wireBacklogKeys :: [Key]
wireBacklogKeys = ["goals", "blocks", "parents"]

wireBacklogCodec :: JSONCodec WireBacklog
wireBacklogCodec = codec

instance HasCodec WireBacklog where
  codec = object "Backlog" objectCodec

instance HasObjectCodec WireBacklog where
  objectCodec =
    WireBacklog
      <$> requiredField "goals" "Goals in the backlog" .= wireGoals
      <*> requiredField "blocks" "Dependency edges" .= wireBlocks
      <*> requiredField "parents" "Parent links" .= wireParents

instance FromJSON WireBacklog where
  -- Use Aeson's (.:) so nested elements go through each type's closed FromJSON,
  -- not autodocodec's open object ValueCodec (which ignores unknown fields).
  parseJSON = withObject "Backlog" $ \o -> do
    unexpectedFields wireBacklogKeys o
    WireBacklog
      <$> o .: "goals"
      <*> o .: "blocks"
      <*> o .: "parents"
