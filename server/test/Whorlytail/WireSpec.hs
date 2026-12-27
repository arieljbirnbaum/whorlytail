{-# LANGUAGE OverloadedStrings #-}
{-# LANGUAGE TypeApplications #-}

module Whorlytail.WireSpec (tests) where

import Data.Aeson (Value (..), eitherDecodeFileStrict, encode, object, parseJSON, toJSON, (.=))
import Data.Aeson.KeyMap qualified as KeyMap
import Data.Aeson.Types (parseEither)
import Data.ByteString.Lazy.Char8 qualified as LB
import Data.Either (isRight)
import Data.Foldable (for_, toList)
import Data.List (isInfixOf, nub)
import Data.Map.Strict qualified as Map
import Data.Text (Text)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Autodocodec (toJSONViaCodec)
import Whorlytail.Wire (jsonSchemaSealedViaCodec, parseJSONClosedViaCodec, sealObjectSchemas)
import Whorlytail.Wire.Accepted (WireAccepted (..), encodeWireAccepted)
import Whorlytail.Wire.Account
  ( WireAccountCommand (..),
    WireSessionDelivery (..),
    parseWireAccountCommand,
  )
import Whorlytail.Wire.Backlog
  ( WireBacklog,
    WireDependencyEdge (..),
    dependencyEdgeKeys,
  )
import Whorlytail.Wire.Command
  ( WireBacklogCommand (..),
    parseWireBacklogCommand,
    parseWireBacklogCommandFromLog,
  )
import Whorlytail.Wire.Plan
  ( WirePlanSnapshot (..),
    WireTrackRow,
    parseStoredPlanSnapshot,
  )
import Whorlytail.Wire.Schema (WireSchemaEntry (..), wireSchemaCatalog)
import Whorlytail.Wire.Time (WireDateTime)
import Whorlytail.Wire.Versioned
  ( WireVersionedRead (..),
    parseWireVersionedRead,
    snapshotKeys,
    unmodifiedKeys,
  )

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Wire"
    [ testCase "dependency edge codec rejects unknown fields" edgeRejectsUnknown,
      testCase "command codec rejects unknown fields" commandRejectsUnknown,
      testCase "live dependency commands require nested edge" liveDependencyRequiresNestedEdge,
      testCase "log decode accepts flat dependency endpoints" logDecodeAcceptsFlatDependency,
      testCase "log decode rejects mixed edge and flat endpoints" logDecodeRejectsMixedDependency,
      testCase "bulk entry rejects envelope fields" bulkEntryRejectsExtras,
      testCase "sealed backlog schema sets additionalProperties false" sealedSchemaClosesObjects,
      testCase "versioned read codec round-trips and rejects unknowns" versionedReadCodec,
      testCase "account command codec rejects unknown fields" accountCommandRejectsUnknown,
      testCase "accepted envelope encodes null accepted" acceptedEnvelope,
      testCase "schema catalog covers every sealed export" schemaCatalogNonEmpty,
      testCase "no sealed export leaves a value unspecified" schemaCatalogIsComplete,
      testCase "no union in a sealed export repeats a member" schemaUnionsAreDistinct,
      testCase "a stored date rejects an unknown field" storedDateRejectsUnknown,
      testCase "dates in the wire fixtures round-trip, and the refused ones fail" dateFixtures,
      testCase "stored snapshots may omit Review fields" storedSnapshotOmitsReview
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

liveDependencyRequiresNestedEdge :: IO ()
liveDependencyRequiresNestedEdge = do
  case parseEither (parseWireBacklogCommand []) nested of
    Right WireAddDependencyEdge {} -> pure ()
    other -> assertFailure ("nested edge failed: " <> show other)
  case parseEither (parseWireBacklogCommand []) flat of
    Left message -> assertBool message ("nested edge" `isInfixOf` message)
    Right _ -> assertFailure "flat dependency was accepted on the live wire"
  where
    nested =
      object
        [ "command" .= ("addDependencyEdge" :: Text),
          "edge"
            .= object
              [ "blocker" .= ("a" :: Text),
                "blocked" .= ("b" :: Text)
              ]
        ]
    flat =
      object
        [ "command" .= ("addDependencyEdge" :: Text),
          "blocker" .= ("a" :: Text),
          "blocked" .= ("b" :: Text)
        ]

logDecodeAcceptsFlatDependency :: IO ()
logDecodeAcceptsFlatDependency = do
  case parseEither parseWireBacklogCommandFromLog flatAdd of
    Right (WireAddDependencyEdge WireDependencyEdge {wireBlocker = "a", wireBlocked = "b"}) ->
      pure ()
    other -> assertFailure ("flat add failed: " <> show other)
  case parseEither parseWireBacklogCommandFromLog flatRemove of
    Right (WireRemoveDependencyEdge WireDependencyEdge {wireBlocker = "a", wireBlocked = "b"}) ->
      pure ()
    other -> assertFailure ("flat remove failed: " <> show other)
  case parseEither parseWireBacklogCommandFromLog nested of
    Right WireAddDependencyEdge {} -> pure ()
    other -> assertFailure ("nested log edge failed: " <> show other)
  where
    flatAdd =
      object
        [ "command" .= ("addDependencyEdge" :: Text),
          "blocker" .= ("a" :: Text),
          "blocked" .= ("b" :: Text)
        ]
    flatRemove =
      object
        [ "command" .= ("removeDependencyEdge" :: Text),
          "blocker" .= ("a" :: Text),
          "blocked" .= ("b" :: Text)
        ]
    nested =
      object
        [ "command" .= ("addDependencyEdge" :: Text),
          "edge"
            .= object
              [ "blocker" .= ("a" :: Text),
                "blocked" .= ("b" :: Text)
              ]
        ]

logDecodeRejectsMixedDependency :: IO ()
logDecodeRejectsMixedDependency =
  case parseEither parseWireBacklogCommandFromLog mixed of
    Left message -> assertBool message ("mix" `isInfixOf` message)
    Right _ -> assertFailure "mixed dependency shape was accepted"
  where
    mixed =
      object
        [ "command" .= ("addDependencyEdge" :: Text),
          "edge"
            .= object
              [ "blocker" .= ("a" :: Text),
                "blocked" .= ("b" :: Text)
              ],
          "blocker" .= ("a" :: Text),
          "blocked" .= ("b" :: Text)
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
  let versionedSchema = jsonSchemaSealedViaCodec @(WireVersionedRead WireBacklog)
  assertBool ("missing additionalProperties on versioned read: " <> LB.unpack (encode versionedSchema)) $
    hasClosedObjects versionedSchema

versionedReadCodec :: IO ()
versionedReadCodec = do
  toJSONViaCodec (WireUnmodified 7 :: WireVersionedRead [Text])
    @?= object ["unmodified" .= Null, "version" .= (7 :: Int)]
  toJSONViaCodec (WireSnapshot 8 ["a" :: Text])
    @?= object ["version" .= (8 :: Int), "result" .= ["a" :: Text]]
  case parseEither parseTextsRead (object ["unmodified" .= Null, "version" .= (7 :: Int)]) of
    Right (WireUnmodified 7) -> pure ()
    other -> assertFailure ("unmodified decode failed: " <> show other)
  case parseEither parseTextsRead (object ["version" .= (8 :: Int), "result" .= ["a" :: Text]]) of
    Right (WireSnapshot 8 ["a"]) -> pure ()
    other -> assertFailure ("snapshot decode failed: " <> show other)
  case parseEither parseTextsRead (object ["version" .= (7 :: Int)]) of
    Left message -> assertBool message ("needs unmodified or result" `isInfixOf` message)
    Right _ -> assertFailure "bare version was accepted"
  case parseEither parseTextsRead invalidUnmodified of
    Left message -> assertBool message ("unexpected" `isInfixOf` message)
    Right _ -> assertFailure "unknown unmodified field was accepted"
  case parseEither parseTextsRead invalidSnapshot of
    Left message -> assertBool message ("unexpected" `isInfixOf` message)
    Right _ -> assertFailure "unknown snapshot field was accepted"
  unmodifiedKeys @?= ["unmodified", "version"]
  snapshotKeys @?= ["version", "result"]
  where
    parseTextsRead = parseWireVersionedRead @[Text]
    invalidUnmodified =
      object
        [ "unmodified" .= Null,
          "version" .= (7 :: Int),
          "note" .= ("x" :: Text)
        ]
    invalidSnapshot =
      object
        [ "version" .= (8 :: Int),
          "result" .= Array mempty,
          "note" .= ("x" :: Text)
        ]

hasClosedObjects :: Value -> Bool
hasClosedObjects value = case value of
  Object o ->
    let nested = all hasClosedObjects (KeyMap.elems o)
        isUnion =
          KeyMap.member "oneOf" o
            || KeyMap.member "anyOf" o
            || KeyMap.member "allOf" o
        isObject =
          KeyMap.lookup "type" o == Just (String "object")
            || KeyMap.member "properties" o
        sealed =
          KeyMap.member "properties" o
            && KeyMap.lookup "additionalProperties" o == Just (Bool False)
     in nested && (isUnion || not isObject || sealed)
  Array xs -> all hasClosedObjects xs
  _ -> True

accountCommandRejectsUnknown :: IO ()
accountCommandRejectsUnknown = do
  case parseEither parseWireAccountCommand valid of
    Right (WireLogIn "alice" "password1" WireAsCookie) -> pure ()
    other -> assertFailure ("valid account command failed: " <> show other)
  case parseEither parseWireAccountCommand invalid of
    Left message -> assertBool message ("unexpected" `isInfixOf` message)
    Right _ -> assertFailure "unknown account field was accepted"
  where
    valid =
      object
        [ "command" .= ("logIn" :: Text),
          "username" .= ("alice" :: Text),
          "password" .= ("password1" :: Text),
          "deliverSessionAs" .= ("cookie" :: Text)
        ]
    invalid =
      object
        [ "command" .= ("logIn" :: Text),
          "username" .= ("alice" :: Text),
          "password" .= ("password1" :: Text),
          "deliverSessionAs" .= ("cookie" :: Text),
          "note" .= ("x" :: Text)
        ]

acceptedEnvelope :: IO ()
acceptedEnvelope = do
  encodeWireAccepted @?= object ["accepted" .= Null]
  toJSONViaCodec WireAccepted @?= object ["accepted" .= Null]

storedSnapshotOmitsReview :: IO ()
storedSnapshotOmitsReview = do
  let legacy =
        object
          [ "goals" .= ([] :: [Value]),
            "blocks" .= ([] :: [Value]),
            "parents" .= ([] :: [Value]),
            "tracks" .= ([] :: [Value]),
            "schedule" .= ([] :: [Value]),
            "dues" .= ([] :: [Value])
          ]
  case parseEither parseStoredPlanSnapshot legacy of
    Left err -> assertFailure err
    Right snapshot -> do
      wireSnapshotCycleReviews snapshot @?= []
      wireSnapshotGoalOutcomes snapshot @?= []
  case parseEither (parseJSON @WirePlanSnapshot) legacy of
    Left _ -> pure ()
    Right _ -> assertFailure "live snapshot decode accepted missing Review fields"

schemaCatalogNonEmpty :: IO ()
schemaCatalogNonEmpty = do
  assertBool "wire schema catalog is empty" (not (null wireSchemaCatalog))
  for_ wireSchemaCatalog $ \entry ->
    assertBool
      ("schema " <> show (schemaName entry) <> " is not fully sealed")
      (hasClosedObjects (schemaValue entry))

-- | Every schema inside a schema, itself included.
subschemas :: Value -> [Value]
subschemas schema = schema : case schema of
  Object o ->
    concatMap subschemas $
      foldMap (foldMap KeyMap.elems . asObject) (KeyMap.lookup "properties" o)
        <> foldMap pure (KeyMap.lookup "items" o)
        <> concat [toList members | key <- ["oneOf", "anyOf"], Just (Array members) <- [KeyMap.lookup key o]]
  _ -> []
  where
    asObject (Object o) = Just o
    asObject _ = Nothing

schemaCatalogIsComplete :: IO ()
schemaCatalogIsComplete =
  [schemaName entry | entry <- wireSchemaCatalog, any unspecified (subschemas (schemaValue entry))] @?= []
  where
    unspecified (Object o) = KeyMap.null (KeyMap.delete "$comment" o)
    unspecified _ = True

schemaUnionsAreDistinct :: IO ()
schemaUnionsAreDistinct =
  [schemaName entry | entry <- wireSchemaCatalog, any repeats (subschemas (schemaValue entry))] @?= []
  where
    repeats (Object o) | Just (Array members) <- KeyMap.lookup "oneOf" o = nub (toList members) /= toList members
    repeats _ = False

dateFixtures :: IO ()
dateFixtures = do
  accepted <- dates "../wire/fixtures/responses.json"
  refused <- dates "../wire/fixtures/refused.json"
  for_ accepted $ \date -> fmap toJSON (decoded date) @?= Right date
  [date | date <- refused, isRight (decoded date)] @?= []
  where
    decoded = parseEither (parseJSON @WireDateTime)
    dates path = do
      fixtures <- eitherDecodeFileStrict path >>= either assertFailure pure
      maybe (assertFailure ("no dates in " <> path)) pure (Map.lookup "DateTime" (fixtures :: Map.Map Text [Value]))

storedDateRejectsUnknown :: IO ()
storedDateRejectsUnknown = do
  accepts (interval []) @?= True
  accepts (interval ["note" .= ("x" :: Text)]) @?= False
  where
    accepts bounds = isRight (parseEither (parseJSON @WireTrackRow) (trackRow bounds))
    trackRow bounds =
      object
        [ "track" .= ("t" :: Text),
          "cycles" .= [object ["cycle" .= ("c" :: Text), "interval" .= bounds]]
        ]
    interval extra = object ["startTime" .= date [], "endTime" .= date extra]
    date extra =
      object
        [ "wall"
            .= object
              ( [ "local" .= ("2026-12-08T00:00:00" :: Text),
                  "timeZone" .= ("Europe/Berlin" :: Text)
                ]
                  <> extra
              )
        ]
