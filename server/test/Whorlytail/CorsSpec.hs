{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.CorsSpec (tests) where

import Data.ByteString (ByteString)
import Data.ByteString.Lazy qualified as LazyByteString
import Data.Text.Encoding (decodeUtf8Lenient)
import Network.HTTP.Types (Header, Method, HeaderName, methodGet, methodOptions, methodPost, statusCode)
import Network.Wai (Application, defaultRequest, requestHeaders, requestMethod)
import Network.Wai.Test (SRequest (..), SResponse (..), runSession, setPath, simpleHeaders, simpleBody, simpleStatus, srequest)
import Test.Tasty (TestTree, testGroup)
import Test.Tasty.HUnit (assertBool, testCase, (@?=))
import Whorlytail.Api.Cors (preflightMaxAgeSeconds)
import Whorlytail.Api.Errors (maxRequestBodyBytes)
import Whorlytail.Api.Handlers (application)
import Whorlytail.Config (AllowedOrigin (..), parseAllowedOrigin)
import Whorlytail.TestAccounts

tests :: TestTree
tests =
  testGroup
    "CORS"
    [ testCase "the allowed origin gets Access-Control-Allow-Origin and Vary: Origin on a response" allowedOriginIsEchoed,
      testCase "a foreign origin, a look-alike origin and no origin get no Access-Control-Allow-Origin" otherOriginsGetNothing,
      testCase "a preflight from the allowed origin is 204 with the right headers and needs no token" preflightIsAnswered,
      testCase "a preflight from another origin is 204 without any permission" foreignPreflight,
      testCase "preflight is only answered on /rpc and /query" preflightOnlyOnApiPaths,
      testCase "typed error responses carry the headers" errorsCarryHeaders,
      testCase "credentials are allowed to the allowed origin only" credentialsOnlyForAllowedOrigin,
      testCase "the allowed origin must be a bare https origin" originParsing
    ]

origin :: ByteString
origin = "https://app.whorlytail.test"

allowOrigin, allowMethods, allowHeaders, maxAge, vary, allowCredentials :: HeaderName
allowOrigin = "Access-Control-Allow-Origin"
allowMethods = "Access-Control-Allow-Methods"
allowHeaders = "Access-Control-Allow-Headers"
maxAge = "Access-Control-Max-Age"
vary = "Vary"
allowCredentials = "Access-Control-Allow-Credentials"

allowedOriginIsEchoed :: IO ()
allowedOriginIsEchoed = withApp $ \app -> do
  response <- send app methodPost "/query" [("Origin", origin), jsonType] "{}"
  statusCode (simpleStatus response) @?= 401
  header allowOrigin response @?= Just origin
  header vary response @?= Just "Origin"

otherOriginsGetNothing :: IO ()
otherOriginsGetNothing = withApp $ \app -> do
  mapM_
    ( \o -> do
        response <- send app methodPost "/query" [("Origin", o), jsonType] "{}"
        statusCode (simpleStatus response) @?= 401
        header allowOrigin response @?= Nothing
        header vary response @?= Just "Origin"
    )
    [ "https://evil.example",
      "http://app.whorlytail.test",
      "https://app.whorlytail.test.evil.example",
      "https://app.whorlytail.test:8443",
      "null",
      ""
    ]
  response <- send app methodPost "/query" [jsonType] "{}"
  header allowOrigin response @?= Nothing

preflightIsAnswered :: IO ()
preflightIsAnswered = withApp $ \app ->
  mapM_
    ( \path -> do
        response <-
          send
            app
            methodOptions
            path
            [ ("Origin", origin),
              ("Access-Control-Request-Method", "POST"),
              ("Access-Control-Request-Headers", "content-type, authorization")
            ]
            ""
        statusCode (simpleStatus response) @?= 204
        simpleBody response @?= ""
        header allowOrigin response @?= Just origin
        header allowMethods response @?= Just "POST"
        header allowHeaders response @?= Just "Content-Type, Authorization"
        header maxAge response @?= Just "7200"
        header vary response @?= Just "Origin"
    )
    ["/rpc", "/query"]
  >> (preflightMaxAgeSeconds @?= 7200)

foreignPreflight :: IO ()
foreignPreflight = withApp $ \app -> do
  response <- send app methodOptions "/rpc" [("Origin", "https://evil.example"), ("Access-Control-Request-Method", "POST")] ""
  statusCode (simpleStatus response) @?= 204
  mapM_ (\name -> header name response @?= Nothing) [allowOrigin, allowMethods, allowHeaders, maxAge]
  header vary response @?= Just "Origin"
  noOrigin <- send app methodOptions "/rpc" [] ""
  statusCode (simpleStatus noOrigin) @?= 204
  header allowOrigin noOrigin @?= Nothing

preflightOnlyOnApiPaths :: IO ()
preflightOnlyOnApiPaths = withApp $ \app -> do
  response <- send app methodOptions "/nope" [("Origin", origin)] ""
  statusCode (simpleStatus response) @?= 404
  header allowOrigin response @?= Just origin
  assertBool "typed JSON body" (not (LazyByteString.null (simpleBody response)))

errorsCarryHeaders :: IO ()
errorsCarryHeaders = withApp $ \app -> do
  let withOrigin = [("Origin", origin)]
  cases <-
    sequence
      [ (,) 401 <$> send app methodPost "/rpc" (withOrigin <> [jsonType]) "{}",
        (,) 404 <$> send app methodPost "/nope" (withOrigin <> [jsonType]) "{}",
        (,) 405 <$> send app methodGet "/query" withOrigin "",
        (,) 413 <$> send app methodPost "/query" (withOrigin <> [jsonType]) (LazyByteString.replicate (fromIntegral maxRequestBodyBytes + 1) 120)
      ]
  mapM_
    ( \(code, response) -> do
        statusCode (simpleStatus response) @?= code
        header allowOrigin response @?= Just origin
        header vary response @?= Just "Origin"
        header "Content-Type" response @?= Just "application/json"
    )
    cases

credentialsOnlyForAllowedOrigin :: IO ()
credentialsOnlyForAllowedOrigin = withApp $ \app -> do
  preflight <- send app methodOptions "/rpc" [("Origin", origin)] ""
  response <- send app methodPost "/query" [("Origin", origin), jsonType] "{}"
  header allowCredentials preflight @?= Just "true"
  header allowCredentials response @?= Just "true"
  -- Nobody else gets it, and the origin is never a wildcard when credentials are allowed
  header allowOrigin response @?= Just origin
  mapM_
    ( \other -> do
        otherPreflight <- send app methodOptions "/rpc" [("Origin", other)] ""
        otherResponse <- send app methodPost "/query" [("Origin", other), jsonType] "{}"
        header allowCredentials otherPreflight @?= Nothing
        header allowCredentials otherResponse @?= Nothing
    )
    ["https://evil.example", "https://app.whorlytail.test.evil.example", "https://sibling.whorlytail.test", "http://app.whorlytail.test", "null"]
  noOrigin <- send app methodPost "/query" [jsonType] "{}"
  header allowCredentials noOrigin @?= Nothing

originParsing :: IO ()
originParsing = do
  parseAllowedOrigin "https://whorlytail.ailurid.app" @?= Just (AllowedOrigin "https://whorlytail.ailurid.app")
  parseAllowedOrigin "https://localhost:5173" @?= Just (AllowedOrigin "https://localhost:5173")
  mapM_
    (\raw -> parseAllowedOrigin raw @?= Nothing)
    ["", "*", "null", "http://whorlytail.ailurid.app", "https://", "https://whorlytail.ailurid.app/", "https://whorlytail.ailurid.app/x", "https://Whorlytail.ailurid.app", "https://a.b:", "https://a.b:x1", "https://a.b:1234567", "whorlytail.ailurid.app"]

-- helpers -------------------------------------------------------------

jsonType :: Header
jsonType = ("Content-Type", "application/json")

withApp :: (Application -> IO a) -> IO a
withApp action = withTestServer $ \testServer ->
  action
    ( application
        (testEnv testServer (AllowedOrigin (decodeUtf8Lenient origin)))
    )

header :: HeaderName -> SResponse -> Maybe ByteString
header name = lookup name . simpleHeaders

send :: Application -> Method -> ByteString -> [Header] -> LazyByteString.ByteString -> IO SResponse
send app method path headers body =
  runSession
    ( srequest
        SRequest
          { simpleRequest = setPath defaultRequest {requestMethod = method, requestHeaders = headers} path,
            simpleRequestBody = body
          }
    )
    app
