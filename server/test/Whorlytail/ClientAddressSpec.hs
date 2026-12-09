{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.ClientAddressSpec (tests) where

import Data.Bits (shiftL, (.|.))
import Data.ByteString (ByteString)
import Data.IP (makeAddrRange, toIPv4w, toIPv6w)
import Data.Word (Word16, Word32)
import Network.Socket (SockAddr (..), tupleToHostAddress, tupleToHostAddress6)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (testCase, (@?=))
import Whorlytail.Api.ClientAddress (ClaimDisposition (..), Client (..), ClientKey (..), clientKey, clientOf)

tests :: TestTree
tests =
  testGroup
    "Client address"
    [ testCase "behind the tunnel, the client is the one Cloudflare names" trustedHeader,
      testCase "from anywhere but the loopback interface the header is ignored" spoofedHeader,
      testCase "a header that is missing or is not exactly one address is not believed" untrustedHeaderValues,
      testCase "an IPv6 client is its /64" ipv6Prefix,
      testCase "a connection that is not IP is one client" otherConnections,
      testCase "claim disposition says whether CF-Connecting-IP was believed, without the address" dispositionsAreReported
    ]

v4Peer :: (Int, Int, Int, Int) -> SockAddr
v4Peer (a, b, c, d) = SockAddrInet 4000 (tupleToHostAddress (fromIntegral a, fromIntegral b, fromIntegral c, fromIntegral d))

v6Peer :: (Word16, Word16, Word16, Word16, Word16, Word16, Word16, Word16) -> SockAddr
v6Peer address = SockAddrInet6 4000 0 (tupleToHostAddress6 address) 0

loopback :: SockAddr
loopback = v4Peer (127, 0, 0, 1)

v4 :: Word32 -> Word32 -> Word32 -> Word32 -> ClientKey
v4 a b c d = ClientV4 (toIPv4w (shiftL a 24 .|. shiftL b 16 .|. shiftL c 8 .|. d))

v6Prefix :: Word16 -> Word16 -> Word16 -> Word16 -> Word16 -> Word16 -> Word16 -> Word16 -> ClientKey
v6Prefix a b c d e f g h =
  ClientV6 (makeAddrRange (toIPv6w (group a b, group c d, group e f, group g h)) 64)
  where
    group hi lo = shiftL (fromIntegral hi) 16 .|. fromIntegral lo

trustedHeader :: IO ()
trustedHeader = do
  clientKey loopback (Just "203.0.113.7") @?= v4 203 0 113 7
  clientKey (v4Peer (127, 4, 5, 6)) (Just "203.0.113.7") @?= v4 203 0 113 7
  clientKey (v6Peer (0, 0, 0, 0, 0, 0, 0, 1)) (Just "203.0.113.7") @?= v4 203 0 113 7
  clientKey loopback (Just "2001:db8:1:2::9") @?= v6Prefix 0x2001 0xdb8 1 2 0 0 0 0

spoofedHeader :: IO ()
spoofedHeader = do
  clientKey (v4Peer (198, 51, 100, 5)) (Just "203.0.113.7") @?= v4 198 51 100 5
  clientKey (v4Peer (198, 51, 100, 5)) (Just "127.0.0.1") @?= v4 198 51 100 5
  clientKey (v6Peer (0x2001, 0xdb8, 0, 0, 0, 0, 0, 5)) (Just "203.0.113.7") @?= v6Prefix 0x2001 0xdb8 0 0 0 0 0 0

untrustedHeaderValues :: IO ()
untrustedHeaderValues = do
  let loopbackClient = v4 127 0 0 1
  clientKey loopback Nothing @?= loopbackClient
  mapM_
    (\claim -> clientKey loopback (Just claim) @?= loopbackClient)
    (["", "unknown", "203.0.113.7, 198.51.100.1", " 203.0.113.7", "203.0.113.7 ", "203.0.113.256", "203.0.113", "example.com", "203.0.113.7\n"] :: [ByteString])

ipv6Prefix :: IO ()
ipv6Prefix = do
  clientKey loopback (Just "2001:db8:1:2::1") @?= clientKey loopback (Just "2001:db8:1:2:ffff:ffff:ffff:ffff")
  clientKey loopback (Just "2001:db8:1:2::1") @?= v6Prefix 0x2001 0xdb8 1 2 0 0 0 0
  assertDifferent (clientKey loopback (Just "2001:db8:1:2::1")) (clientKey loopback (Just "2001:db8:1:3::1"))
  where
    assertDifferent a b = (a == b) @?= False

otherConnections :: IO ()
otherConnections = clientKey (SockAddrUnix "/run/whorlytail.sock") (Just "203.0.113.7") @?= ClientOther

dispositionsAreReported :: IO ()
dispositionsAreReported = do
  claimDisposition (clientOf loopback (Just "203.0.113.7")) @?= ClaimBelieved
  claimDisposition (clientOf loopback Nothing) @?= ClaimMissing
  claimDisposition (clientOf loopback (Just "not an address")) @?= ClaimMissing
  claimDisposition (clientOf (v4Peer (198, 51, 100, 5)) (Just "203.0.113.7")) @?= ClaimIgnored
  clientKeyOf (clientOf loopback (Just "203.0.113.7")) @?= v4 203 0 113 7
