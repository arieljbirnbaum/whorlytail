{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Sqlite
  ( prepareConnection,
  )
where

import Database.SQLite.Simple (Connection, execute_)

-- busy_timeout must run before journal_mode = WAL: switching into WAL takes an
-- exclusive lock, and a zero timeout fails that wait immediately under contention.
prepareConnection :: Connection -> IO ()
prepareConnection conn = do
  execute_ conn "PRAGMA busy_timeout = 5000"
  execute_ conn "PRAGMA journal_mode = WAL"
  execute_ conn "PRAGMA foreign_keys = ON"
