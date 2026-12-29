{-# LANGUAGE OverloadedStrings #-}
{-# LANGUAGE TypeApplications #-}

-- | Catalog of sealed JSON Schemas for every autodocodec wire type.
module Whorlytail.Wire.Schema
  ( WireSchemaEntry (..),
    wireSchemaCatalog,
    writeWireSchemas,
    writeAccountRules,
  )
where

import Data.Aeson (Value)
import Data.Aeson.Encode.Pretty
  ( Config (..),
    Indent (Spaces),
    defConfig,
    encodePretty',
  )
import Data.ByteString.Lazy qualified as LBS
import Data.Foldable (for_)
import Data.Set qualified as Set
import Data.Text (Text)
import Data.Text qualified as Text
import System.Directory (createDirectoryIfMissing, listDirectory, removeFile)
import System.FilePath (takeExtension, (</>))
import Whorlytail.Wire (jsonSchemaSealedViaCodec)
import Whorlytail.Wire.Accepted (WireAccepted, WireAcceptedAt, WireRejected)
import Whorlytail.Wire.Account (WireAccountCommand, WireSessionDelivery)
import Whorlytail.Wire.AccountRules (accountRulesValue)
import Whorlytail.Wire.Backlog
  ( WireBacklog,
    WireDependencyEdge,
    WireGoal,
    WireParentEdge,
  )
import Whorlytail.Wire.Command (WireBacklogCommand, WireBacklogStep)
import Whorlytail.Wire.Envelope
  ( WireBacklogQueryEnvelope,
    WirePlanQueryEnvelope,
    WirePlanRouting,
    WireProfileQueryEnvelope,
  )
import Whorlytail.Wire.Error
  ( WireEmptyObject,
    WireErrorBody,
    WirePayloadTooLarge,
    WireRateLimited,
    WireRejectedAt,
    WireRetryAfter,
    WireSessionBody,
    WireVersionMismatch,
  )
import Whorlytail.Wire.Plan
  ( WireCycleRemark,
    WireCycleReview,
    WireCycleRow,
    WireDueRow,
    WireGoalOutcome,
    WireInterval,
    WirePlacement,
    WirePlanSnapshot,
    WireTrackRow,
    WireTrackScale,
    WireTrackScaleRow,
  )
import Whorlytail.Wire.Plans (WirePlanAccent, WirePlanCommand, WirePlanListing, WirePlanQuery)
import Whorlytail.Wire.Profile
  ( WireProfile,
    WireProfileCommand,
    WireProfileEmail,
    WireProfileQuery,
  )
import Whorlytail.Wire.Query (WireBacklogQuery)
import Whorlytail.Wire.Rejection (WireRejectionName)
import Whorlytail.Wire.Request
  ( WireBacklogCommandEnvelope,
    WireCommandRequest,
    WirePlanCommandEnvelope,
    WireProfileCommandEnvelope,
    WireQueryRequest,
  )
import Whorlytail.Wire.Time (WireDateTime)
import Whorlytail.Wire.Versioned (WireVersionedRead)
import Whorlytail.Wire.WorkingData (WireWorkingData)

data WireSchemaEntry = WireSchemaEntry
  { schemaName :: Text,
    schemaValue :: Value
  }

wireSchemaCatalog :: [WireSchemaEntry]
wireSchemaCatalog =
  [ entry "DependencyEdge" (jsonSchemaSealedViaCodec @WireDependencyEdge),
    entry "ParentEdge" (jsonSchemaSealedViaCodec @WireParentEdge),
    entry "Goal" (jsonSchemaSealedViaCodec @WireGoal),
    entry "Backlog" (jsonSchemaSealedViaCodec @WireBacklog),
    entry "BacklogCommand" (jsonSchemaSealedViaCodec @WireBacklogCommand),
    entry "BacklogStep" (jsonSchemaSealedViaCodec @WireBacklogStep),
    entry "CycleInterval" (jsonSchemaSealedViaCodec @WireInterval),
    entry "SchedulePlacement" (jsonSchemaSealedViaCodec @WirePlacement),
    entry "CycleRow" (jsonSchemaSealedViaCodec @WireCycleRow),
    entry "TrackRow" (jsonSchemaSealedViaCodec @WireTrackRow),
    entry "DueRow" (jsonSchemaSealedViaCodec @WireDueRow),
    entry "CycleRemark" (jsonSchemaSealedViaCodec @WireCycleRemark),
    entry "CycleReview" (jsonSchemaSealedViaCodec @WireCycleReview),
    entry "GoalOutcome" (jsonSchemaSealedViaCodec @WireGoalOutcome),
    entry "TrackScale" (jsonSchemaSealedViaCodec @WireTrackScale),
    entry "TrackScaleRow" (jsonSchemaSealedViaCodec @WireTrackScaleRow),
    entry "PlanAccent" (jsonSchemaSealedViaCodec @WirePlanAccent),
    entry "PlanSnapshot" (jsonSchemaSealedViaCodec @WirePlanSnapshot),
    entry "DateTime" (jsonSchemaSealedViaCodec @WireDateTime),
    entry "GoalsRead" (jsonSchemaSealedViaCodec @(WireVersionedRead [WireGoal])),
    entry "BlocksRead" (jsonSchemaSealedViaCodec @(WireVersionedRead [WireDependencyEdge])),
    entry "ParentsRead" (jsonSchemaSealedViaCodec @(WireVersionedRead [WireParentEdge])),
    entry "TracksRead" (jsonSchemaSealedViaCodec @(WireVersionedRead [WireTrackRow])),
    entry "ScheduleRead" (jsonSchemaSealedViaCodec @(WireVersionedRead [WirePlacement])),
    entry "DuesRead" (jsonSchemaSealedViaCodec @(WireVersionedRead [WireDueRow])),
    entry "PlanSnapshotRead" (jsonSchemaSealedViaCodec @(WireVersionedRead WirePlanSnapshot)),
    entry "PlanListRead" (jsonSchemaSealedViaCodec @(WireVersionedRead [WirePlanListing])),
    entry "ProfileRead" (jsonSchemaSealedViaCodec @(WireVersionedRead WireProfile)),
    entry "Accepted" (jsonSchemaSealedViaCodec @WireAccepted),
    entry "AcceptedAt" (jsonSchemaSealedViaCodec @WireAcceptedAt),
    entry "RejectionName" (jsonSchemaSealedViaCodec @WireRejectionName),
    entry "Rejected" (jsonSchemaSealedViaCodec @WireRejected),
    entry "SessionDelivery" (jsonSchemaSealedViaCodec @WireSessionDelivery),
    entry "AccountCommand" (jsonSchemaSealedViaCodec @WireAccountCommand),
    entry "ProfileCommand" (jsonSchemaSealedViaCodec @WireProfileCommand),
    entry "ProfileQuery" (jsonSchemaSealedViaCodec @WireProfileQuery),
    entry "ProfileEmail" (jsonSchemaSealedViaCodec @WireProfileEmail),
    entry "Profile" (jsonSchemaSealedViaCodec @WireProfile),
    entry "PlanCommand" (jsonSchemaSealedViaCodec @WirePlanCommand),
    entry "PlanQuery" (jsonSchemaSealedViaCodec @WirePlanQuery),
    entry "PlanListing" (jsonSchemaSealedViaCodec @WirePlanListing),
    entry "BacklogQuery" (jsonSchemaSealedViaCodec @WireBacklogQuery),
    entry "BacklogQueryEnvelope" (jsonSchemaSealedViaCodec @WireBacklogQueryEnvelope),
    entry "PlanQueryEnvelope" (jsonSchemaSealedViaCodec @WirePlanQueryEnvelope),
    entry "ProfileQueryEnvelope" (jsonSchemaSealedViaCodec @WireProfileQueryEnvelope),
    entry "BacklogCommandEnvelope" (jsonSchemaSealedViaCodec @WireBacklogCommandEnvelope),
    entry "PlanCommandEnvelope" (jsonSchemaSealedViaCodec @WirePlanCommandEnvelope),
    entry "ProfileCommandEnvelope" (jsonSchemaSealedViaCodec @WireProfileCommandEnvelope),
    entry "QueryRequest" (jsonSchemaSealedViaCodec @WireQueryRequest),
    entry "CommandRequest" (jsonSchemaSealedViaCodec @WireCommandRequest),
    entry "PlanRouting" (jsonSchemaSealedViaCodec @WirePlanRouting),
    entry "EmptyObject" (jsonSchemaSealedViaCodec @WireEmptyObject),
    entry "RetryAfter" (jsonSchemaSealedViaCodec @WireRetryAfter),
    entry "RateLimited" (jsonSchemaSealedViaCodec @WireRateLimited),
    entry "VersionMismatch" (jsonSchemaSealedViaCodec @WireVersionMismatch),
    entry "PayloadTooLarge" (jsonSchemaSealedViaCodec @WirePayloadTooLarge),
    entry "ErrorBody" (jsonSchemaSealedViaCodec @WireErrorBody),
    entry "RejectedAt" (jsonSchemaSealedViaCodec @WireRejectedAt),
    entry "SessionBody" (jsonSchemaSealedViaCodec @WireSessionBody),
    entry "WorkingData" (jsonSchemaSealedViaCodec @WireWorkingData)
  ]
  where
    entry name value = WireSchemaEntry name value

prettyConfig :: Config
prettyConfig =
  defConfig
    { confIndent = Spaces 2,
      confCompare = compare,
      confTrailingNewline = True
    }

writeWireSchemas :: FilePath -> IO ()
writeWireSchemas directory = do
  createDirectoryIfMissing True directory
  let expected =
        Set.fromList
          [ Text.unpack schemaName <> ".json"
            | WireSchemaEntry {schemaName} <- wireSchemaCatalog
          ]
  existing <- listDirectory directory
  for_ existing $ \name ->
    case (Set.member name expected, takeExtension name == ".json") of
      (False, True) -> removeFile (directory </> name)
      _ -> pure ()
  for_ wireSchemaCatalog $ \WireSchemaEntry {schemaName, schemaValue} -> do
    let path = directory </> (Text.unpack schemaName <> ".json")
    LBS.writeFile path (encodePretty' prettyConfig schemaValue)

writeAccountRules :: FilePath -> IO ()
writeAccountRules path = LBS.writeFile path (encodePretty' prettyConfig accountRulesValue)
