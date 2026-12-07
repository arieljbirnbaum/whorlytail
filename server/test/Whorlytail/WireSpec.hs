{-# LANGUAGE OverloadedStrings #-}
{-# LANGUAGE TypeApplications #-}

module Whorlytail.WireSpec (tests) where

import Data.Aeson (Value (..), encode, object, (.=))
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (parseEither)
import Data.ByteString.Lazy.Char8 qualified as LB
import Data.List (isInfixOf)
import Data.Text (Text)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Whorlytail.Wire (jsonSchemaSealedViaCodec, parseJSONClosedViaCodec, sealObjectSchemas)
import Whorlytail.Wire.Backlog
  ( WireBacklog,
    WireDependencyEdge (..),
    dependencyEdgeKeys,
  )
import Whorlytail.Wire.Command
  ( WireBacklogCommand (..),
    parseWireBacklogCommand,
  )

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Wire"
    [ testCase "dependency edge codec rejects unknown fields" edgeRejectsUnknown,
      testCase "command codec rejects unknown fields" commandRejectsUnknown,
      testCase "bulk entry rejects envelope fields" bulkEntryRejectsExtras,
      testCase "sealed backlog schema sets additionalProperties false" sealedSchemaClosesObjects
    ]

edgeRejectsUnknown :: IO ()
edgeRejectsUnknown = do
  case parseEither (parseJSONClosedViaCodec @WireDependencyEdge dependencyEdgeKeys) valid of
    Right WireDependencyEdge {wireBlocker = "a", wireBlocked = "b"} -> pure ()
    other -> assertFailure ("valid edge failed: " <> show other)
  case parseEither (parseJSONClosedViaCodec @WireDependencyEdge dependencyEdgeKeys) invalid of
    Left message -> assertBool message ("unexpected" `isInfixOf` message)
    Right _ -> assertFailure "unknown field was accepted"
  where
    valid = object ["blocker" .= ("a" :: Text), "blocked" .= ("b" :: Text)]
    invalid =
      object
        [ "blocker" .= ("a" :: Text),
          "blocked" .= ("b" :: Text),
          "note" .= ("x" :: Text)
        ]

commandRejectsUnknown :: IO ()
commandRejectsUnknown = do
  case parseEither (parseWireBacklogCommand []) valid of
    Right WireRemoveGoal {} -> pure ()
    other -> assertFailure ("valid command failed: " <> show other)
  case parseEither (parseWireBacklogCommand []) invalid of
    Left message -> assertBool message ("unexpected" `isInfixOf` message)
    Right _ -> assertFailure "unknown field was accepted"
  where
    valid =
      object
        [ "command" .= ("removeGoal" :: Text),
          "goal" .= ("00000000-0000-0000-0000-000000000001" :: Text)
        ]
    invalid =
      object
        [ "command" .= ("removeGoal" :: Text),
          "goal" .= ("00000000-0000-0000-0000-000000000001" :: Text),
          "note" .= ("x" :: Text)
        ]

bulkEntryRejectsExtras :: IO ()
bulkEntryRejectsExtras = do
  case parseEither (parseWireBacklogCommand []) body of
    Left message -> assertBool message ("idempotencyKey" `isInfixOf` message)
    Right _ -> assertFailure "inner envelope field was accepted"
  where
    body =
      object
        [ "command" .= ("bulk" :: Text),
          "commands"
            .= [ object
                   [ "command" .= ("setState" :: Text),
                     "state" .= ("completed" :: Text),
                     "goal" .= ("00000000-0000-0000-0000-000000000001" :: Text),
                     "idempotencyKey" .= ("inner" :: Text)
                   ]
               ]
        ]

sealedSchemaClosesObjects :: IO ()
sealedSchemaClosesObjects = do
  let schema = jsonSchemaSealedViaCodec @WireBacklog
  assertBool ("missing additionalProperties on root: " <> LB.unpack (encode schema)) $
    hasClosedObjects schema
  let unsealed = object ["type" .= ("object" :: Text), "properties" .= object []]
  sealObjectSchemas unsealed
    @?= object
      [ "type" .= ("object" :: Text),
        "properties" .= object [],
        "additionalProperties" .= False
      ]

hasClosedObjects :: Value -> Bool
hasClosedObjects value = case value of
  Object o ->
    let here =
          KeyMap.member "properties" o
            && KeyMap.lookup "additionalProperties" o == Just (Bool False)
        nested = all hasClosedObjects (KeyMap.elems o)
     in (not (KeyMap.member "properties" o) || here) && nested
  Array xs -> all hasClosedObjects xs
  _ -> True
