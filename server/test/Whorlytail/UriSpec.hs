{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.UriSpec (tests) where

import Data.UUID.Types qualified as UUID
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (testCase, (@?=))
import Whorlytail.Accounts.Types (Username (..))
import Whorlytail.Api.Uri
import Whorlytail.Backlog (GoalId, Uid (..))
import Whorlytail.Config (ServerName (..))
import Whorlytail.Plan (CycleId, TrackId)
import Whorlytail.TestAccounts (planIdFrom)

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Api.Uri"
    [ testCase "a rendered plan uri parses back" $
        parsePlanUri context (renderPlanUri context plan) @?= Right plan,
      testCase "a rendered goal uri parses back" $
        parseGoalUri context plan (renderGoalUri context plan goal) @?= Right goal,
      testCase "a rendered track uri parses back" $
        parseTrackUri context plan (renderTrackUri context plan track) @?= Right track,
      testCase "a rendered cycle uri parses back" $
        parseCycleUri context plan (renderCycleUri context plan cycleId) @?= Right cycleId,
      testCase "the grammar is whorlytail://user@server/plan/<uuid>/goal/<uuid>" $
        renderGoalUri context plan goal
          @?= "whorlytail://ada@whorlytail.example/plan/00000000-0000-0001-0000-000000000001/goal/00000000-0000-0000-0000-000000000007",
      testCase "track and cycle uris are flat under the plan" $ do
        renderTrackUri context plan track
          @?= "whorlytail://ada@whorlytail.example/plan/00000000-0000-0001-0000-000000000001/track/00000000-0000-0000-0000-000000000008"
        renderCycleUri context plan cycleId
          @?= "whorlytail://ada@whorlytail.example/plan/00000000-0000-0001-0000-000000000001/cycle/00000000-0000-0000-0000-000000000009",
      testCase "a goal uri is not a plan uri" $
        let uri = renderGoalUri context plan goal in parsePlanUri context uri @?= Left (MalformedUri uri),
      testCase "a plan uri is not a goal uri" $
        let uri = renderPlanUri context plan in parseGoalUri context plan uri @?= Left (MalformedUri uri),
      testCase "a track uri is not a cycle uri" $
        let uri = renderTrackUri context plan track in parseCycleUri context plan uri @?= Left (MalformedUri uri),
      testCase "malformed uris are rejected" $
        mapM_
          (\uri -> parsePlanUri context uri @?= Left (MalformedUri uri))
          [ "",
            "ada@whorlytail.example/plan/00000000-0000-0001-0000-000000000001",
            "https://ada@whorlytail.example/plan/00000000-0000-0001-0000-000000000001",
            "whorlytail://whorlytail.example/plan/00000000-0000-0001-0000-000000000001",
            "whorlytail://ada@whorlytail.example/plan/not-a-uuid",
            "whorlytail://ada@whorlytail.example/plan/00000000-0000-0001-0000-00000000000A",
            "whorlytail://ada@whorlytail.example/plan/00000000-0000-0001-0000-000000000001/",
            "whorlytail://ada@whorlytail.example/plans/00000000-0000-0001-0000-000000000001",
            "whorlytail://%61da@whorlytail.example/plan/00000000-0000-0001-0000-000000000001",
            "whorlytail://a/b@whorlytail.example/plan/00000000-0000-0001-0000-000000000001",
            "whorlytail://a@b@whorlytail.example/plan/00000000-0000-0001-0000-000000000001",
            "whorlytail://a%2@whorlytail.example/plan/00000000-0000-0001-0000-000000000001",
            "whorlytail://a%ZZ@whorlytail.example/plan/00000000-0000-0001-0000-000000000001",
            "whorlytail://a%FF@whorlytail.example/plan/00000000-0000-0001-0000-000000000001",
            "whorlytail://a%0A@whorlytail.example/plan/00000000-0000-0001-0000-000000000001"
          ],
      testCase "usernames are percent-encoded in uris" $ do
        let user = UriContext (Username "Zoë @/%") (ServerName "whorlytail.example")
            encoded = "whorlytail://Zo%C3%AB%20%40%2F%25@whorlytail.example/plan/00000000-0000-0001-0000-000000000001"
        renderPlanUri user plan @?= encoded
        parsePlanUri user encoded @?= Right plan
        parseGoalUri user plan (renderGoalUri user plan goal) @?= Right goal
        parseTrackUri user plan (renderTrackUri user plan track) @?= Right track
        parseCycleUri user plan (renderCycleUri user plan cycleId) @?= Right cycleId
        parsePlanUri context encoded @?= Left (ForeignUser encoded),
      testCase "another server's uri is foreign" $
        let uri = renderPlanUri (UriContext (Username "ada") (ServerName "elsewhere.example")) plan in parsePlanUri context uri @?= Left (ForeignServer uri),
      testCase "another user's uri is foreign" $
        let uri = renderPlanUri (UriContext (Username "bob") (ServerName "whorlytail.example")) plan in parsePlanUri context uri @?= Left (ForeignUser uri),
      testCase "a goal of another plan is refused" $
        let uri = renderGoalUri context (planIdFrom 2) goal in parseGoalUri context plan uri @?= Left (OtherPlan uri)
    ]
  where
    plan = planIdFrom 1
    goal = Uid (UUID.fromWords64 0 7) :: GoalId
    track = Uid (UUID.fromWords64 0 8) :: TrackId
    cycleId = Uid (UUID.fromWords64 0 9) :: CycleId

context :: UriContext
context = UriContext (Username "ada") (ServerName "whorlytail.example")

