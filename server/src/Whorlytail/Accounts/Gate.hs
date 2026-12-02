module Whorlytail.Accounts.Gate
  ( Gate,
    newGate,
    withGate,
    occupancy,
  )
where

import Control.Concurrent.QSem (QSem, newQSem, signalQSem, waitQSem)
import Control.Concurrent.STM (TVar, atomically, modifyTVar', newTVarIO, readTVar, readTVarIO, writeTVar)
import Control.Exception (bracket, bracket_)
import Control.Monad (when)

-- Lets only so many actions run at once and only so many more wait for a turn
data Gate = Gate
  { turns :: QSem,
    -- Actions running or waiting
    inSystem :: TVar Int,
    capacity :: Int
  }

-- newGate running waiting
newGate :: Int -> Int -> IO Gate
newGate running waiting = do
  slots <- newQSem running
  present <- newTVarIO 0
  pure (Gate slots present (running + waiting))

-- Runs the action when it has a turn, or gives up at once with Nothing if too many are already in.
-- The turn is given back however the action ends.
withGate :: Gate -> IO a -> IO (Maybe a)
withGate gate action =
  bracket enter leave $ \entered ->
    if entered
      then Just <$> bracket_ (waitQSem (turns gate)) (signalQSem (turns gate)) action
      else pure Nothing
  where
    enter = atomically $ do
      present <- readTVar (inSystem gate)
      if present < capacity gate
        then writeTVar (inSystem gate) (present + 1) >> pure True
        else pure False
    leave entered = when entered (atomically (modifyTVar' (inSystem gate) (subtract 1)))

-- How many actions are running or waiting
occupancy :: Gate -> IO Int
occupancy = readTVarIO . inSystem
