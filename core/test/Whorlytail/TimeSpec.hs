{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.TimeSpec (tests) where

import Data.Either (isLeft)
import Data.Maybe (catMaybes)
import Data.Map.Strict qualified as Map
import Data.Set (Set)
import Data.Set qualified as Set
import Data.Text (Text)
import Data.Text.Encoding (decodeUtf8)
import Data.Time (DiffTime, Day (..), LocalTime (..), TimeOfDay (..), UTCTime (..), addLocalTime, addUTCTime, diffUTCTime, fromGregorian, secondsToDiffTime, timeZoneMinutes)
import Data.Time.Zones (timeZoneForUTCTime, utcToLocalTimeTZ)
import Data.Time.Zones.All (TZLabel, toTZName)
import Hedgehog (Gen, Property, assert, cover, forAll, property, withTests, (===))
import Hedgehog.Gen qualified as Gen
import Hedgehog.Range qualified as Range
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, assertFailure, testCase, (@?=))
import Test.Tasty.Hedgehog (testProperty)
import Whorlytail.Time
import Whorlytail.Time.Zone

tests :: TestTree
tests =
  testGroup
    "Whorlytail.Time"
    [ zoneNameTests,
      cascadeTests,
      resolutionTests,
      zonedLawTests
    ]

-- Helpers

zone :: Text -> IO ZoneName
zone name = either (assertFailure . show) pure (parseZoneName name)

utc :: Integer -> Int -> Int -> Int -> Int -> UTCTime
utc year month day hour minute =
  UTCTime (fromGregorian year month day) (secondsToDiffTime (fromIntegral (hour * 3600 + minute * 60)))

local :: Integer -> Int -> Int -> Int -> Int -> LocalTime
local year month day hour minute = LocalTime (fromGregorian year month day) (TimeOfDay hour minute 0)

resolvedInstant :: ZoneName -> LocalTime -> UTCTime
resolvedInstant name wall = zonedInstant (resolve (Wall wall name))

-- Zone names

zoneNameTests :: TestTree
zoneNameTests =
  testGroup
    "zone names"
    [ testCase "known IANA names are accepted and render back unchanged" $ do
        mapM_
          (\name -> fmap renderZoneName (parseZoneName name) @?= Right name)
          ["Europe/Berlin", "America/New_York", "Asia/Kolkata", "Pacific/Apia", "UTC", "US/Pacific"],
      testCase "every name in the bundled database round-trips" $
        mapM_
          (\label -> let name = labelName label in fmap renderZoneName (parseZoneName name) @?= Right name)
          [minBound .. maxBound],
      testCase "unknown names, wrong case, padding and offsets are refused" $
        mapM_
          (\name -> assertBool (show name) (isLeft (parseZoneName name)))
          ["", "Mars/Base", "europe/berlin", " Europe/Berlin", "Europe/Berlin ", "UTC+1", "+01:00", "Europe/"],
      testCase "the refusal carries the rejected text" $
        parseZoneName "Mars/Base" @?= Left (UnknownZone "Mars/Base")
    ]

labelName :: TZLabel -> Text
labelName = decodeUtf8 . toTZName

-- The zone cascade

cascadeTests :: TestTree
cascadeTests =
  testGroup
    "zone cascade"
    [ testCase "with no overrides the account's zone applies" $ do
        berlin <- zone "Europe/Berlin"
        effectiveZone berlin [] @?= berlin
        effectiveZone berlin [Nothing, Nothing] @?= berlin,
      testCase "a plan override replaces the account's zone" $ do
        berlin <- zone "Europe/Berlin"
        newYork <- zone "America/New_York"
        effectiveZone berlin [Just newYork] @?= newYork,
      testCase "an inner override replaces an outer one, and an unset level passes the outer one through" $ do
        berlin <- zone "Europe/Berlin"
        newYork <- zone "America/New_York"
        tokyo <- zone "Asia/Tokyo"
        effectiveZone berlin [Just newYork, Just tokyo] @?= tokyo
        effectiveZone berlin [Just newYork, Nothing] @?= newYork
        effectiveZone berlin [Nothing, Just tokyo] @?= tokyo,
      testProperty "the innermost level that is set wins" $ property $ do
        account <- forAll genZone
        overrides <- forAll (Gen.list (Range.linear 0 5) (Gen.maybe genZone))
        effectiveZone account overrides === last (account : catMaybes overrides)
    ]

-- Resolving wall-clock times

resolutionTests :: TestTree
resolutionTests =
  testGroup
    "wall-clock times"
    [ testCase "a time that exists once keeps its offset" $ do
        berlin <- zone "Europe/Berlin"
        resolvedInstant berlin (local 2026 7 1 12 0) @?= utc 2026 7 1 10 0
        resolvedInstant berlin (local 2026 1 1 12 0) @?= utc 2026 1 1 11 0,
      testCase "a time in a gap uses the offset from before the transition" $ do
        berlin <- zone "Europe/Berlin"
        resolvedInstant berlin (local 2026 3 29 2 30) @?= utc 2026 3 29 1 30
        resolvedInstant berlin (local 2026 3 29 2 0) @?= utc 2026 3 29 1 0
        resolvedInstant berlin (local 2026 3 29 2 59) @?= utc 2026 3 29 1 59,
      testCase "a gap time lands after the gap on the wall clock" $ do
        berlin <- zone "Europe/Berlin"
        wallClock (resolve (Wall (local 2026 3 29 2 30) berlin)) @?= local 2026 3 29 3 30,
      testCase "the first time after a gap and the last time before it are unaffected" $ do
        berlin <- zone "Europe/Berlin"
        resolvedInstant berlin (local 2026 3 29 3 0) @?= utc 2026 3 29 1 0
        resolvedInstant berlin (local 2026 3 29 1 59) @?= utc 2026 3 29 0 59,
      testCase "an ambiguous time takes its first occurrence" $ do
        berlin <- zone "Europe/Berlin"
        resolvedInstant berlin (local 2026 10 25 2 30) @?= utc 2026 10 25 0 30
        resolvedInstant berlin (local 2026 10 25 2 0) @?= utc 2026 10 25 0 0
        resolvedInstant berlin (local 2026 10 25 2 59) @?= utc 2026 10 25 0 59,
      testCase "the first time after an overlap is unambiguous" $ do
        berlin <- zone "Europe/Berlin"
        resolvedInstant berlin (local 2026 10 25 3 0) @?= utc 2026 10 25 2 0,
      testCase "a gap in a western zone uses the earlier, smaller offset" $ do
        newYork <- zone "America/New_York"
        resolvedInstant newYork (local 2026 3 8 2 30) @?= utc 2026 3 8 7 30
        wallClock (resolve (Wall (local 2026 3 8 2 30) newYork)) @?= local 2026 3 8 3 30,
      testCase "an overlap in a western zone takes the daylight-time occurrence" $ do
        newYork <- zone "America/New_York"
        resolvedInstant newYork (local 2026 11 1 1 30) @?= utc 2026 11 1 5 30,
      testCase "southern-hemisphere transitions fall in the other half of the year" $ do
        sydney <- zone "Australia/Sydney"
        resolvedInstant sydney (local 2026 10 4 2 30) @?= utc 2026 10 3 16 30
        resolvedInstant sydney (local 2026 4 5 2 30) @?= utc 2026 4 4 15 30,
      testCase "a half-hour transition shifts by half an hour, and its overlap takes the first occurrence" $ do
        lordHowe <- zone "Australia/Lord_Howe"
        wallClock (resolve (Wall (local 2026 10 4 2 15) lordHowe)) @?= local 2026 10 4 2 45
        resolvedInstant lordHowe (local 2026 4 5 1 45) @?= utc 2026 4 4 14 45,
      testCase "a skipped calendar day moves to the same time the next day" $ do
        apia <- zone "Pacific/Apia"
        wallClock (resolve (Wall (local 2011 12 30 12 0) apia)) @?= local 2011 12 31 12 0,
      testCase "a zone without transitions never has a gap or an overlap" $ do
        utcZone <- zone "UTC"
        resolvedInstant utcZone (local 2026 3 29 2 30) @?= utc 2026 3 29 2 30,
      testCase "a fixed instant resolves to itself, keeping its zone" $ do
        tokyo <- zone "Asia/Tokyo"
        let fixed = Zoned (utc 2026 5 1 0 0) tokyo
            resolved = resolve (Fixed fixed)
        (zonedInstant resolved, zonedZone resolved) @?= (utc 2026 5 1 0 0, tokyo),
      testProperty "resolution agrees with an oracle built from the zone's offsets" (withTests 1000 resolutionMatchesOracle),
      testProperty "a resolved wall-clock time is never before the one asked for, and equal unless it was in a gap" $
        property $ do
          name <- forAll genOracleZone
          wall <- forAll (genNearTransition name)
          let resolved = wallClock (resolve (Wall wall name))
          assert (resolved >= wall)
          assert (resolved == wall || isGap name wall)
    ]

-- What the oracle knows about a zone between 2020 and 2030, worked out once from the zone's rules
data ZoneFacts = ZoneFacts
  { factOffsets :: Set Int,
    factTransitions :: [UTCTime]
  }

zoneFacts :: Map.Map ZoneName ZoneFacts
zoneFacts = Map.fromList [(name, factsOf name) | name <- oracleZones]
  where
    factsOf name =
      ZoneFacts
        { factOffsets = Set.fromList [offsetAt name instant * 60 | instant <- samples],
          factTransitions = [exactChange name earlier later | (earlier, later) <- zip samples (drop 1 samples), offsetAt name earlier /= offsetAt name later]
        }
    samples = [addUTCTime (fromIntegral (halfDay * 43200 :: Int)) (utc 2020 1 1 0 0) | halfDay <- [0 .. 7300 :: Int]]

offsetAt :: ZoneName -> UTCTime -> Int
offsetAt name = timeZoneMinutes . timeZoneForUTCTime (zoneRules name)

-- The first second at which the offset is the later one, found by bisection between two samples
exactChange :: ZoneName -> UTCTime -> UTCTime -> UTCTime
exactChange name earlier later
  | addUTCTime 1 earlier >= later = later
  | offsetAt name middle == offsetAt name earlier = exactChange name middle later
  | otherwise = exactChange name earlier middle
  where
    middle = addUTCTime (diffUTCTime later earlier / 2) earlier

offsetsOf :: ZoneName -> Set Int
offsetsOf name = maybe Set.empty factOffsets (Map.lookup name zoneFacts)

transitionsOf :: ZoneName -> [UTCTime]
transitionsOf name = maybe [] factTransitions (Map.lookup name zoneFacts)

-- Every instant that shows as the given wall-clock time under one of the zone's offsets
instantsShowing :: ZoneName -> LocalTime -> [UTCTime]
instantsShowing name wall =
  [ candidate
  | offsetSeconds <- Set.toList (offsetsOf name),
    let candidate = addUTCTime (negate (fromIntegral offsetSeconds)) (localAsUtc wall),
    utcToLocalTimeTZ (zoneRules name) candidate == wall
  ]

localAsUtc :: LocalTime -> UTCTime
localAsUtc (LocalTime day timeOfDay) = UTCTime day (timeOfDayToSeconds timeOfDay)
  where
    timeOfDayToSeconds (TimeOfDay hour minute second) =
      secondsToDiffTime (fromIntegral (hour * 3600 + minute * 60)) + realToFrac second

isGap :: ZoneName -> LocalTime -> Bool
isGap name wall = null (instantsShowing name wall)

oracleResolution :: ZoneName -> LocalTime -> UTCTime
oracleResolution name wall = case instantsShowing name wall of
  [] -> addUTCTime (negate (fromIntegral (minimum (Set.toList (offsetsOf name))))) (localAsUtc wall)
  instants -> minimum instants

resolutionMatchesOracle :: Property
resolutionMatchesOracle = property $ do
  name <- forAll genOracleZone
  wall <- forAll (genNearTransition name)
  cover 10 "in a gap" (isGap name wall)
  cover 10 "ambiguous" (length (instantsShowing name wall) > 1)
  cover 10 "unique" (length (instantsShowing name wall) == 1)
  zonedInstant (resolve (Wall wall name)) === oracleResolution name wall

-- Zones with exactly two offsets between 2020 and 2030, in both hemispheres and with a half-hour step
oracleZones :: [ZoneName]
oracleZones = [name | Right name <- map parseZoneName ["Europe/Berlin", "America/New_York", "Australia/Sydney", "Australia/Lord_Howe", "America/Santiago"]]

genOracleZone :: Gen ZoneName
genOracleZone = Gen.element oracleZones

-- The wall clock within an hour and a half of the wall clock that the zone shows when its offset changes.
-- Gaps and overlaps live only on the wall clock, so the shift is applied there.
genNearTransition :: ZoneName -> Gen LocalTime
genNearTransition name = do
  changeAt <- Gen.element (transitionsOf name)
  shiftMinutes <- Gen.int (Range.constant (-90) 90)
  pure (addLocalTime (fromIntegral (shiftMinutes * 60)) (utcToLocalTimeTZ (zoneRules name) changeAt))

genLocalTime :: Gen LocalTime
genLocalTime = do
  day <- Gen.int (Range.constant 58849 62501)
  minuteOfDay <- Gen.int (Range.constant 0 1439)
  pure (LocalTime (ModifiedJulianDay (fromIntegral day)) (TimeOfDay (minuteOfDay `div` 60) (minuteOfDay `mod` 60) 0))

-- Order on Zoned follows the instant. The zone is not part of the comparison.

genZone :: Gen ZoneName
genZone = Gen.element zones
  where
    zones = [name | Right name <- map parseZoneName ["Europe/Berlin", "America/New_York", "Asia/Tokyo", "Pacific/Apia", "UTC", "Asia/Kolkata", "Pacific/Kiritimati"]]

genInstant :: Gen UTCTime
genInstant = do
  day <- Gen.int (Range.constant 55000 70000)
  seconds <- Gen.int (Range.constant 0 86399)
  pure (UTCTime (ModifiedJulianDay (fromIntegral day)) (fromIntegral seconds :: DiffTime))

genZoned :: Gen Zoned
genZoned = Zoned <$> genInstant <*> genZone

zonedLawTests :: TestTree
zonedLawTests =
  testGroup
    "Zoned is a total preorder on its instant"
    [ testProperty "reflexive" $ property $ do
        a <- forAll genZoned
        assert (atOrBefore a a),
      testProperty "transitive" $ property $ do
        a <- forAll genZoned
        b <- forAll genZoned
        c <- forAll genZoned
        assert (not (atOrBefore a b && atOrBefore b c) || atOrBefore a c),
      testProperty "total" $ property $ do
        a <- forAll genZoned
        b <- forAll genZoned
        assert (atOrBefore a b || atOrBefore b a),
      testProperty "the zone does not change the order" $ property $ do
        instantA <- forAll genInstant
        instantB <- forAll genInstant
        zoneA <- forAll genZone
        zoneB <- forAll genZone
        atOrBefore (Zoned instantA zoneA) (Zoned instantB zoneB) === (instantA <= instantB),
      testProperty "one moment in two zones is equivalent" $ property $ do
        instant <- forAll genInstant
        zoneA <- forAll genZone
        zoneB <- forAll genZone
        assert (sameMoment (Zoned instant zoneA) (Zoned instant zoneB)),
      testCase "equivalent values are not equal: the zone and the wall clock differ" $ do
        berlin <- zone "Europe/Berlin"
        tokyo <- zone "Asia/Tokyo"
        let inBerlin = Zoned (utc 2026 6 1 12 0) berlin
            inTokyo = Zoned (utc 2026 6 1 12 0) tokyo
        assertBool "same moment" (sameMoment inBerlin inTokyo)
        zonedZone inBerlin == zonedZone inTokyo @?= False
        wallClock inBerlin == wallClock inTokyo @?= False,
      testProperty "resolving a wall-clock time keeps its zone" $ property $ do
        name <- forAll genOracleZone
        wall <- forAll genLocalTime
        zonedZone (resolve (Wall wall name)) === name,
      testProperty "a fixed instant is unchanged by resolution" $ property $ do
        zoned <- forAll genZoned
        zonedInstant (resolve (Fixed zoned)) === zonedInstant zoned
    ]
