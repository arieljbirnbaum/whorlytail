{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Plan-scoped backlog query tags owned by autodocodec.
module Whorlytail.Wire.Query
  ( WireBacklogQuery (..),
    backlogQueryKeys,
    backlogQueryTagCodec,
    parseWireBacklogQuery,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    HasObjectCodec (..),
    JSONCodec,
    object,
    parseJSONViaCodec,
    requiredFieldWith,
    stringConstCodec,
    (.=),
  )
import Data.Aeson (FromJSON (..), Key, Object, ToJSON (..), Value (..), withObject)
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (Parser)
import Data.List.NonEmpty (NonEmpty ((:|)))
import Whorlytail.Wire (unexpectedFields)

data WireBacklogQuery
  = WireGoals
  | WireBlocks
  | WireParents
  | WireTracks
  | WireSchedule
  | WireDues
  | WireSnapshot
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireBacklogQuery

backlogQueryKeys :: [Key]
backlogQueryKeys = ["query"]

backlogQueryTagCodec :: JSONCodec WireBacklogQuery
backlogQueryTagCodec =
  stringConstCodec $
    (WireGoals, "goals")
      :| [ (WireBlocks, "blocks"),
           (WireParents, "parents"),
           (WireTracks, "tracks"),
           (WireSchedule, "schedule"),
           (WireDues, "dues"),
           (WireSnapshot, "snapshot")
         ]

instance HasCodec WireBacklogQuery where
  codec = object "BacklogQuery" objectCodec

instance HasObjectCodec WireBacklogQuery where
  objectCodec =
    id
      <$> requiredFieldWith "query" backlogQueryTagCodec "Backlog query tag" .= id

-- | Decode a backlog query. @extra@ names envelope keys (@plan@, @version@) allowed beside the codec's own;
-- only the codec's keys are passed to autodocodec.
parseWireBacklogQuery :: [Key] -> Object -> Parser WireBacklogQuery
parseWireBacklogQuery extra fields = do
  unexpectedFields (backlogQueryKeys <> extra) fields
  parseJSONViaCodec (Object (KeyMap.filterWithKey (\k _ -> k `elem` backlogQueryKeys) fields))

instance FromJSON WireBacklogQuery where
  parseJSON = withObject "BacklogQuery" (parseWireBacklogQuery [])
