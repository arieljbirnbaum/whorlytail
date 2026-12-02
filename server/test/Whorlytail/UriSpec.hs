{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.UriSpec (tests) where

import Data.UUID.Types qualified as UUID
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (testCase, (@?=))
import Whorlytail.Accounts.Types (Username (..))
import Whorlytail.Api.Uri
import Whorlytail.Backlog (GoalId, Uid (..))
import Whorlytail.Config (ServerName (..))
import Whorlytail.TestAccounts (planIdFrom)

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Api.Uri"
    [ testCase "a rendered plan uri parses back" $
        parsePlanUri context (renderPlanUri context plan) @?= Right plan,
      testCase "a rendered goal uri parses back" $
        parseGoalUri context plan (renderGoalUri context plan goal) @?= Right goal,
      testCase "the grammar is whorlytail://user@server/plan/<uuid>/goal/<uuid>" $
        renderGoalUri context plan goal
          @?= "whorlytail://ada@whorlytail.example/plan/00000000-0000-0001-0000-000000000001/goal/00000000-0000-0000-0000-000000000007",
      testCase "a goal uri is not a plan uri" $
        let uri = renderGoalUri context plan goal in parsePlanUri context uri @?= Left (MalformedUri uri),
      testCase "a plan uri is not a goal uri" $
        let uri = renderPlanUri context plan in parseGoalUri context plan uri @?= Left (MalformedUri uri),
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
            "whorlytail://Ada@whorlytail.example/plan/00000000-0000-0001-0000-000000000001"
          ],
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

context :: UriContext
context = UriContext (Username "ada") (ServerName "whorlytail.example")

