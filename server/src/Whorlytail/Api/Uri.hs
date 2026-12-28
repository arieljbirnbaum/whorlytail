{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Uri
  ( UriContext (..),
    UriRejection (..),
    renderPlanUri,
    renderGoalUri,
    renderTrackUri,
    renderCycleUri,
    parsePlanUri,
    parseGoalUri,
    parseTrackUri,
    parseCycleUri,
    goalUris,
    planUris,
    encodeUriRejection,
  )
where

import Control.Monad (guard)
import Data.Aeson (Value, object, (.=))
import Data.ByteString qualified as ByteString
import Data.Char (chr, digitToInt, isAscii, isAsciiLower, isAsciiUpper, isDigit, isHexDigit, ord, toUpper)
import Data.Text (Text)
import Data.Text.Encoding qualified as TextEncoding
import Data.Text qualified as Text
import Data.UUID.Types qualified as UUID
import Data.Word (Word8)
import Numeric (showHex)
import Whorlytail.Accounts.Types (PlanId (..), Username (..), usernameIsValid)
import Whorlytail.Backlog (GoalId, Uid (..))
import Whorlytail.Config (ServerName (..), serverNameIsValid)
import Whorlytail.Json (GoalIds (..), PlanIds (..), canonicalUuid)
import Whorlytail.Plan (CycleId, TrackId)

scheme :: Text
scheme = "whorlytail://"

data UriContext = UriContext
  { uriUser :: Username,
    uriServer :: ServerName
  }

data UriRejection
  = MalformedUri Text
  | ForeignServer Text
  | ForeignUser Text
  | OtherPlan Text
  deriving (Eq, Show)

data EntityKind
  = GoalEntity GoalId
  | TrackEntity TrackId
  | CycleEntity CycleId

data ParsedUri = ParsedUri
  { parsedUser :: Text,
    parsedServer :: Text,
    parsedPlan :: PlanId,
    parsedEntity :: Maybe EntityKind
  }

-- RFC 3986 unreserved characters stay as they are; every other UTF-8 byte is percent-encoded
encodeUser :: Text -> Text
encodeUser = Text.concat . map encodeByte . ByteString.unpack . TextEncoding.encodeUtf8
  where
    encodeByte byte
      | isAsciiLower c || isAsciiUpper c || isDigit c || c `elem` ("-._~" :: String) = Text.singleton c
      | otherwise = Text.pack ('%' : (if byte < 16 then "0" else "") <> map toUpper (showHex byte ""))
      where
        c = chr (fromIntegral byte)

decodeUser :: Text -> Maybe Text
decodeUser encoded = do
  bytes <- decode (Text.unpack encoded)
  user <- either (const Nothing) Just (TextEncoding.decodeUtf8' (ByteString.pack bytes))
  guard (encodeUser user == encoded)
  pure user
  where
    decode :: String -> Maybe [Word8]
    decode [] = Just []
    decode ('%' : high : low : rest)
      | isHexDigit high && isHexDigit low =
          (fromIntegral (digitToInt high * 16 + digitToInt low) :) <$> decode rest
    decode ('%' : _) = Nothing
    decode (c : rest)
      | isAscii c = (fromIntegral (ord c) :) <$> decode rest
      | otherwise = Nothing

renderPlanUri :: UriContext -> PlanId -> Text
renderPlanUri (UriContext (Username user) (ServerName server)) (PlanId plan) =
  scheme <> encodeUser user <> "@" <> server <> "/plan/" <> UUID.toText plan

renderGoalUri :: UriContext -> PlanId -> GoalId -> Text
renderGoalUri context plan (Uid goal) = renderPlanUri context plan <> "/goal/" <> UUID.toText goal

renderTrackUri :: UriContext -> PlanId -> TrackId -> Text
renderTrackUri context plan (Uid track) = renderPlanUri context plan <> "/track/" <> UUID.toText track

renderCycleUri :: UriContext -> PlanId -> CycleId -> Text
renderCycleUri context plan (Uid cycleUuid) = renderPlanUri context plan <> "/cycle/" <> UUID.toText cycleUuid

parsePlanUri :: UriContext -> Text -> Either UriRejection PlanId
parsePlanUri context uri = do
  parsed <- parseUri uri
  checkAuthority context uri parsed
  case parsedEntity parsed of
    Nothing -> Right (parsedPlan parsed)
    Just _ -> Left (MalformedUri uri)

parseGoalUri :: UriContext -> PlanId -> Text -> Either UriRejection GoalId
parseGoalUri context plan uri = parseEntityUri context plan uri $ \case
  GoalEntity goalId -> Just goalId
  _ -> Nothing

parseTrackUri :: UriContext -> PlanId -> Text -> Either UriRejection TrackId
parseTrackUri context plan uri = parseEntityUri context plan uri $ \case
  TrackEntity trackId -> Just trackId
  _ -> Nothing

parseCycleUri :: UriContext -> PlanId -> Text -> Either UriRejection CycleId
parseCycleUri context plan uri = parseEntityUri context plan uri $ \case
  CycleEntity cycleId -> Just cycleId
  _ -> Nothing

parseEntityUri ::
  UriContext ->
  PlanId ->
  Text ->
  (EntityKind -> Maybe a) ->
  Either UriRejection a
parseEntityUri context plan uri pick = do
  parsed <- parseUri uri
  checkAuthority context uri parsed
  if parsedPlan parsed /= plan
    then Left (OtherPlan uri)
    else case parsedEntity parsed >>= pick of
      Just value -> Right value
      Nothing -> Left (MalformedUri uri)

goalUris :: UriContext -> PlanId -> GoalIds UriRejection
goalUris context plan = planGoalIds (planUris context plan)

planUris :: UriContext -> PlanId -> PlanIds UriRejection
planUris context plan =
  PlanIds
    { planGoalIds =
        GoalIds
          { renderGoalId = renderGoalUri context plan,
            resolveGoalId = parseGoalUri context plan
          },
      renderTrackId = renderTrackUri context plan,
      resolveTrackId = parseTrackUri context plan,
      renderCycleId = renderCycleUri context plan,
      resolveCycleId = parseCycleUri context plan
    }

checkAuthority :: UriContext -> Text -> ParsedUri -> Either UriRejection ()
checkAuthority (UriContext (Username user) (ServerName server)) uri parsed
  | parsedServer parsed /= server = Left (ForeignServer uri)
  | parsedUser parsed /= user = Left (ForeignUser uri)
  | otherwise = Right ()

parseUri :: Text -> Either UriRejection ParsedUri
parseUri uri = maybe (Left (MalformedUri uri)) Right $ do
  rest <- Text.stripPrefix scheme uri
  let (encodedUser, afterUser) = Text.breakOn "@" rest
  user <- decodeUser encodedUser
  authorityAndPath <- Text.stripPrefix "@" afterUser
  let (server, path) = Text.breakOn "/" authorityAndPath
  guard (usernameIsValid user && serverNameIsValid server)
  case Text.splitOn "/" path of
    ["", "plan", plan] ->
      ParsedUri user server <$> planId plan <*> pure Nothing
    ["", "plan", plan, "goal", goal] ->
      ParsedUri user server <$> planId plan <*> (Just . GoalEntity <$> entityId goal)
    ["", "plan", plan, "track", track] ->
      ParsedUri user server <$> planId plan <*> (Just . TrackEntity <$> entityId track)
    ["", "plan", plan, "cycle", cycleText] ->
      ParsedUri user server <$> planId plan <*> (Just . CycleEntity <$> entityId cycleText)
    _ -> Nothing
  where
    planId = either (const Nothing) (Just . PlanId) . canonicalUuid
    entityId = either (const Nothing) (Just . Uid) . canonicalUuid

encodeUriRejection :: UriRejection -> Value
encodeUriRejection rejection = case rejection of
  MalformedUri uri -> object ["malformedUri" .= uri]
  ForeignServer uri -> object ["foreignServer" .= uri]
  ForeignUser uri -> object ["foreignUser" .= uri]
  OtherPlan uri -> object ["otherPlan" .= uri]
