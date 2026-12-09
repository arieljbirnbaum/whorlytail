{-# LANGUAGE OverloadedStrings #-}

-- Who is calling, for rate limiting.
--
-- The server listens on 127.0.0.1 only, so every connection it sees comes from this machine:
-- cloudflared, which forwards what Cloudflare received, or a local process. Cloudflare puts the
-- address it saw the browser connect from into CF-Connecting-IP, replacing any such header the
-- browser sent. That header is believed only when the connection itself is from the loopback
-- interface. A connection from anywhere else (which the listening address rules out today, and
-- which a changed listening address must not turn into a spoofing hole) is identified by its own
-- address, and its CF-Connecting-IP is ignored. X-Forwarded-For is never used: a client can add to it.
module Whorlytail.Api.ClientAddress
  ( ClientKey (..),
    ClaimDisposition (..),
    Client (..),
    clientOf,
    clientKey,
  )
where

import Data.ByteString (ByteString)
import Data.ByteString.Char8 qualified as Char8
import Data.IP (AddrRange, IP (..), IPv4, IPv6, isMatchedTo, makeAddrRange, toIPv4w, toIPv6w)
import Data.IP qualified as IP
import Data.Text qualified as Text
import Data.Text.Encoding (decodeUtf8')
import Network.Socket (SockAddr)
import Text.Read (readMaybe)

-- An IPv6 client is told apart by its /64, which is what one subscriber gets at the least;
-- limiting single addresses would let one subscriber use billions of them
data ClientKey
  = ClientV4 IPv4
  | ClientV6 (AddrRange IPv6)
  | -- A connection that is neither IPv4 nor IPv6, all counted as one client
    ClientOther
  deriving (Eq, Ord, Show)

-- Whether CF-Connecting-IP was present and used. Logged as counts only; never the address itself.
data ClaimDisposition
  = -- The peer was loopback and the header was exactly one address, so the client is that address
    ClaimBelieved
  | -- The peer was loopback but the header was missing or not an address, so everyone shares loopback
    ClaimMissing
  | -- The peer was not loopback, so the header was ignored and the peer itself is the client
    ClaimIgnored
  deriving (Eq, Ord, Show, Enum, Bounded)

data Client = Client
  { clientKeyOf :: ClientKey,
    claimDisposition :: ClaimDisposition
  }
  deriving (Eq, Show)

-- The peer is the other end of the connection; the claim is the CF-Connecting-IP header, if any
clientOf :: SockAddr -> Maybe ByteString -> Client
clientOf peer claim = case IP.fromSockAddr peer of
  Nothing -> Client ClientOther ClaimIgnored
  Just (peerIp, _)
    | isLoopback peerIp ->
        case claim >>= parseAddress of
          Just address -> Client (keyOf address) ClaimBelieved
          Nothing -> Client (keyOf peerIp) ClaimMissing
    | otherwise -> Client (keyOf peerIp) ClaimIgnored

clientKey :: SockAddr -> Maybe ByteString -> ClientKey
clientKey peer claim = clientKeyOf (clientOf peer claim)

-- Exactly one address and nothing else. Reading is lenient about spaces around a value, so the
-- characters of an address are checked first.
parseAddress :: ByteString -> Maybe IP
parseAddress raw
  | Char8.all (`elem` ("0123456789abcdefABCDEF:." :: String)) raw = either (const Nothing) (readMaybe . Text.unpack) (decodeUtf8' raw)
  | otherwise = Nothing

keyOf :: IP -> ClientKey
keyOf (IPv4 address) = ClientV4 address
keyOf (IPv6 address) = ClientV6 (makeAddrRange address 64)

isLoopback :: IP -> Bool
isLoopback (IPv4 address) = address `isMatchedTo` makeAddrRange (toIPv4w 0x7f000000) 8
isLoopback (IPv6 address) = address == toIPv6w (0, 0, 0, 1)
