{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Api.Uri
  ( UriContext (..),
    UriRejection (..),
    renderPlanUri,
    renderGoalUri,
    parsePlanUri,
    parseGoalUri,
    goalUris,
    encodeUriRejection,
  )
where

import Control.Monad (guard)
import Data.Aeson (Value, object, (.=))
import Data.Text (Text)
import Data.Text qualified as Text
import Data.UUID.Types qualified as UUID
import Whorlytail.Accounts.Types (PlanId (..), Username (..), usernameIsValid)
import Whorlytail.Backlog (GoalId, Uid (..))
import Whorlytail.Config (ServerName (..), serverNameIsValid)
import Whorlytail.Json (GoalIds (..), canonicalUuid)

-- plan-uri = "whorlytail://" user "@" server "/plan/" uuid
-- goal-uri = plan-uri "/goal/" uuid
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

data ParsedUri = ParsedUri
  { parsedUser :: Text,
    parsedServer :: Text,
    parsedPlan :: PlanId,
    parsedGoal :: Maybe GoalId
  }

scheme :: Text
scheme = "whorlytail://"

renderPlanUri :: UriContext -> PlanId -> Text
renderPlanUri (UriContext (Username user) (ServerName server)) (PlanId plan) =
  scheme <> user <> "@" <> server <> "/plan/" <> UUID.toText plan

renderGoalUri :: UriContext -> PlanId -> GoalId -> Text
renderGoalUri context plan (Uid goal) = renderPlanUri context plan <> "/goal/" <> UUID.toText goal

parsePlanUri :: UriContext -> Text -> Either UriRejection PlanId
parsePlanUri context uri = do
  parsed <- parseUri uri
  checkAuthority context uri parsed
  case parsedGoal parsed of
    Nothing -> Right (parsedPlan parsed)
    Just _ -> Left (MalformedUri uri)

parseGoalUri :: UriContext -> PlanId -> Text -> Either UriRejection GoalId
parseGoalUri context plan uri = do
  parsed <- parseUri uri
  checkAuthority context uri parsed
  if parsedPlan parsed /= plan
    then Left (OtherPlan uri)
    else maybe (Left (MalformedUri uri)) Right (parsedGoal parsed)

goalUris :: UriContext -> PlanId -> GoalIds UriRejection
goalUris context plan =
  GoalIds
    { renderGoalId = renderGoalUri context plan,
      resolveGoalId = parseGoalUri context plan
    }

checkAuthority :: UriContext -> Text -> ParsedUri -> Either UriRejection ()
checkAuthority (UriContext (Username user) (ServerName server)) uri parsed
  | parsedServer parsed /= server = Left (ForeignServer uri)
  | parsedUser parsed /= user = Left (ForeignUser uri)
  | otherwise = Right ()

parseUri :: Text -> Either UriRejection ParsedUri
parseUri uri = maybe (Left (MalformedUri uri)) Right $ do
  rest <- Text.stripPrefix scheme uri
  let (user, afterUser) = Text.breakOn "@" rest
  authorityAndPath <- Text.stripPrefix "@" afterUser
  let (server, path) = Text.breakOn "/" authorityAndPath
  guard (usernameIsValid user && serverNameIsValid server)
  case Text.splitOn "/" path of
    ["", "plan", plan] -> ParsedUri user server <$> planId plan <*> pure Nothing
    ["", "plan", plan, "goal", goal] -> ParsedUri user server <$> planId plan <*> (Just <$> goalId goal)
    _ -> Nothing
  where
    planId = either (const Nothing) (Just . PlanId) . canonicalUuid
    goalId = either (const Nothing) (Just . Uid) . canonicalUuid

encodeUriRejection :: UriRejection -> Value
encodeUriRejection rejection = case rejection of
  MalformedUri uri -> object ["malformedUri" .= uri]
  ForeignServer uri -> object ["foreignServer" .= uri]
  ForeignUser uri -> object ["foreignUser" .= uri]
  OtherPlan uri -> object ["otherPlan" .= uri]
