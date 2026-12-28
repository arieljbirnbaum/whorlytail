module Main (main) where

import Data.List (sortOn)
import Data.Text (unpack)
import System.Environment (getArgs)
import System.Exit (die)
import Whorlytail.Wire.Schema (WireSchemaEntry (..), wireSchemaCatalog, writeAccountRules, writeWireSchemas)

main :: IO ()
main = do
  args <- getArgs
  case args of
    ["--list"] ->
      mapM_ (putStrLn . unpack . schemaName) (sortOn schemaName wireSchemaCatalog)
    ["--account-rules", path] -> writeAccountRules path
    [directory] -> writeWireSchemas directory
    _ -> die "usage: whorlytail-wire-schema DIR | whorlytail-wire-schema --account-rules FILE | whorlytail-wire-schema --list"
