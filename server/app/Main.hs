module Main (main) where

import System.Environment (getArgs)
import Whorlytail.Server (runCommandLine)

main :: IO ()
main = getArgs >>= runCommandLine
