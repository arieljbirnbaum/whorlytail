{-# LANGUAGE DerivingVia #-}
{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}
{-# LANGUAGE TypeApplications #-}

-- | Backlog command wire shapes owned by autodocodec.
module Whorlytail.Wire.Command
  ( WireBacklogCommand (..),
    commandKeys,
    parseWireBacklogCommand,
    wireBacklogCommandCodec,
  )
where

import Autodocodec
  ( Autodocodec (..),
    HasCodec (..),
    HasObjectCodec (..),
    JSONCodec,
    JSONObjectCodec,
    bimapCodec,
    discriminatedUnionCodec,
    mapToDecoder,
    mapToEncoder,
    object,
    parseJSONVia,
    requiredField,
    requiredFieldWith,
    toJSONVia,
    (.=),
  )
import Data.Aeson (Key, ToJSON (..), Value, withObject, (.:))
import Data.Aeson.Types (Parser, parseEither)
import Data.HashMap.Strict qualified as HashMap
import Data.Text (Text)
import Whorlytail.Backlog (GoalPayload (..), GoalStatus)
import Whorlytail.Wire (unexpectedFields)
import Whorlytail.Wire.Backlog
  ( WireDependencyEdge,
    WireParentEdge (..),
    goalPayloadObjectCodec,
    goalStatusCodec,
  )

data WireBacklogCommand
  = WireSetGoal Text GoalPayload
  | WireRemoveGoal Text
  | WireAddDependencyEdge WireDependencyEdge
  | WireRemoveDependencyEdge WireDependencyEdge
  | WireSetParent WireParentEdge
  | WireUnsetParent Text
  | WireSetState GoalStatus Text
  | WireBulk [WireBacklogCommand]
  deriving stock (Eq, Show)
  deriving (ToJSON) via Autodocodec WireBacklogCommand

commandKeys :: Text -> Maybe [Key]
commandKeys = \case
  "setGoal" -> Just ["command", "goal", "title", "description"]
  "removeGoal" -> Just ["command", "goal"]
  "addDependencyEdge" -> Just ["command", "edge"]
  "removeDependencyEdge" -> Just ["command", "edge"]
  "setParent" -> Just ["command", "child", "parent"]
  "unsetParent" -> Just ["command", "goal"]
  "setState" -> Just ["command", "state", "goal"]
  "bulk" -> Just ["command", "commands"]
  _ -> Nothing

wireBacklogCommandCodec :: JSONCodec WireBacklogCommand
wireBacklogCommandCodec = codec

instance HasCodec WireBacklogCommand where
  codec = object "BacklogCommand" objectCodec

instance HasObjectCodec WireBacklogCommand where
  objectCodec = discriminatedUnionCodec "command" enc dec
    where
      goalField = requiredField "goal" "Goal id"
      parentFields = objectCodec :: JSONObjectCodec WireParentEdge
      setGoalFields =
        (,)
          <$> goalField .= fst
          <*> goalPayloadObjectCodec .= snd
      edgeField = requiredField "edge" "Dependency edge"
      setStateFields =
        (,)
          <$> requiredFieldWith "state" goalStatusCodec "New status" .= fst
          <*> goalField .= snd
      commandsField =
        requiredFieldWith "commands" closedCommandListCodec "Bulk entries"
      enc = \case
        WireSetGoal goal payload -> ("setGoal", mapToEncoder (goal, payload) setGoalFields)
        WireRemoveGoal goal -> ("removeGoal", mapToEncoder goal goalField)
        WireAddDependencyEdge edge -> ("addDependencyEdge", mapToEncoder edge edgeField)
        WireRemoveDependencyEdge edge -> ("removeDependencyEdge", mapToEncoder edge edgeField)
        WireSetParent edge -> ("setParent", mapToEncoder edge parentFields)
        WireUnsetParent goal -> ("unsetParent", mapToEncoder goal goalField)
        WireSetState status goal -> ("setState", mapToEncoder (status, goal) setStateFields)
        WireBulk commands -> ("bulk", mapToEncoder commands commandsField)
      dec =
        HashMap.fromList
          [ ("setGoal", ("setGoal", mapToDecoder (uncurry WireSetGoal) setGoalFields)),
            ("removeGoal", ("removeGoal", mapToDecoder WireRemoveGoal goalField)),
            ( "addDependencyEdge",
              ("addDependencyEdge", mapToDecoder WireAddDependencyEdge edgeField)
            ),
            ( "removeDependencyEdge",
              ("removeDependencyEdge", mapToDecoder WireRemoveDependencyEdge edgeField)
            ),
            ("setParent", ("setParent", mapToDecoder WireSetParent parentFields)),
            ("unsetParent", ("unsetParent", mapToDecoder WireUnsetParent goalField)),
            ("setState", ("setState", mapToDecoder (uncurry WireSetState) setStateFields)),
            ("bulk", ("bulk", mapToDecoder WireBulk commandsField))
          ]

closedCommandListCodec :: JSONCodec [WireBacklogCommand]
closedCommandListCodec =
  bimapCodec decode encode (codec @[Value])
  where
    decode values = traverse (parseEither (parseWireBacklogCommand [])) values
    encode = map (toJSONVia codec)

-- | Closed decode: allow-list depends on the command tag, plus optional outer extras.
parseWireBacklogCommand :: [Key] -> Value -> Parser WireBacklogCommand
parseWireBacklogCommand extra = withObject "BacklogCommand" $ \o -> do
  tag <- o .: "command"
  own <- maybe (fail ("unknown command " <> show tag)) pure (commandKeys tag)
  unexpectedFields (own <> extra) o
  case tag of
    "setGoal" ->
      WireSetGoal
        <$> o .: "goal"
        <*> (GoalPayload <$> o .: "title" <*> o .: "description")
    "removeGoal" -> WireRemoveGoal <$> o .: "goal"
    "addDependencyEdge" -> WireAddDependencyEdge <$> o .: "edge"
    "removeDependencyEdge" -> WireRemoveDependencyEdge <$> o .: "edge"
    "setParent" ->
      WireSetParent <$> (WireParentEdge <$> o .: "child" <*> o .: "parent")
    "unsetParent" -> WireUnsetParent <$> o .: "goal"
    "setState" ->
      WireSetState
        <$> ((o .: "state") >>= parseJSONVia goalStatusCodec)
        <*> o .: "goal"
    "bulk" -> do
      entries <- o .: "commands"
      WireBulk <$> traverse (parseWireBacklogCommand []) entries
    _ -> fail ("unknown command " <> show tag)
