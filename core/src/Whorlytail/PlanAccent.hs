{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.PlanAccent
  ( PlanAccent (..),
    renderPlanAccent,
    parsePlanAccent,
  )
where

import Data.List (find)
import Data.Text (Text)

data PlanAccent
  = TealAccent
  | EmeraldAccent
  | CobaltAccent
  | PlumAccent
  | BerryAccent
  | AmberAccent
  | TerracottaAccent
  | SlateAccent
  deriving (Eq, Show, Enum, Bounded)

renderPlanAccent :: PlanAccent -> Text
renderPlanAccent accent = case accent of
  TealAccent -> "teal"
  EmeraldAccent -> "emerald"
  CobaltAccent -> "cobalt"
  PlumAccent -> "plum"
  BerryAccent -> "berry"
  AmberAccent -> "amber"
  TerracottaAccent -> "terracotta"
  SlateAccent -> "slate"

parsePlanAccent :: Text -> Maybe PlanAccent
parsePlanAccent name = find ((== name) . renderPlanAccent) [minBound .. maxBound]
