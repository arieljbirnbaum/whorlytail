{-# LANGUAGE LambdaCase #-}
{-# LANGUAGE OverloadedStrings #-}

module Whorlytail.Accounts.Db
  ( AccountsDb,
    openAccountsDb,
    OpenError (..),
    insertInvite,
    redeemInvite,
    lookupCredentials,
    setAccountTimeZone,
    setPlanTimeZone,
    insertSession,
    lookupSession,
    touchSession,
    deleteSession,
    deleteExpiredSessions,
    setPasswordEndingSessions,
    replacePassword,
    createPlan,
    createPlanOn,
    renamePlan,
    renamePlanOn,
    listPlans,
    listPlansAt,
    readAccount,
    setAccountTimeZoneOn,
    setPlanTimeZoneOn,
    planIsOwnedBy,
    deleteAccount,
    WriteEffect (..),
    WorkingResult (..),
    commitWorkingCommand,
  )
where

import Control.Monad (void, when)
import Data.ByteString qualified as ByteString
import Data.ByteString.Lazy qualified as LazyByteString
import Data.Int (Int64)
import Data.Text (Text)
import Data.Time (UTCTime)
import Data.Time.Clock.POSIX (posixSecondsToUTCTime, utcTimeToPOSIXSeconds)
import Data.UUID.Types qualified as UUID
import Data.Word (Word32)
import Database.SQLite.Simple
  ( Connection,
    Only (..),
    changes,
    execute,
    execute_,
    lastInsertRowId,
    query,
    withConnection,
    withImmediateTransaction,
  )
import Database.SQLite.Simple.FromField (FromField (..), returnError)
import Database.SQLite.Simple.Ok (Ok (..))
import Database.SQLite.Simple.ToField (ToField (..))
import Database.SQLite.Simple.FromField qualified as FromField
import Whorlytail.Accounts.Migrations (MigrationError, migrate)
import Whorlytail.Accounts.SessionPolicy (ExpiryCutoffs (..), SessionPolicy, SessionTimes (..), expiryCutoffs)
import Whorlytail.Accounts.Types
import Whorlytail.Time.Zone (ZoneName, parseZoneName, renderZoneName)

newtype AccountsDb = AccountsDb FilePath

newtype OpenError = MigrationFailed MigrationError
  deriving (Eq, Show)

openAccountsDb :: FilePath -> IO (Either OpenError AccountsDb)
openAccountsDb path = do
  migrated <- withConnection path $ \conn -> do
    execute_ conn "PRAGMA journal_mode = WAL"
    migrate conn
  pure (either (Left . MigrationFailed) (const (Right (AccountsDb path))) migrated)

withAccounts :: AccountsDb -> (Connection -> IO a) -> IO a
withAccounts (AccountsDb path) action =
  withConnection path $ \conn -> do
    execute_ conn "PRAGMA foreign_keys = ON"
    action conn

-- A zone is stored by name. A stored name the bundled database does not know is corruption, not a client error.
newtype ZoneColumn = ZoneColumn ZoneName

instance ToField ZoneColumn where
  toField (ZoneColumn zone) = toField (renderZoneName zone)

instance FromField ZoneColumn where
  fromField field = do
    name <- fromField field
    case parseZoneName name of
      Right zone -> Ok (ZoneColumn zone)
      Left _ -> returnError FromField.ConversionFailed field "time zone is not in the bundled tz database"

-- An instant is stored as whole seconds since the epoch
newtype InstantColumn = InstantColumn UTCTime

instance ToField InstantColumn where
  toField (InstantColumn instant) = toField (floor (utcTimeToPOSIXSeconds instant) :: Int64)

instance FromField InstantColumn where
  fromField field = do
    seconds <- fromField field
    pure (InstantColumn (posixSecondsToUTCTime (fromIntegral (seconds :: Int64))))

newtype PlanIdBlob = PlanIdBlob PlanId

instance ToField PlanIdBlob where
  toField (PlanIdBlob (PlanId uuid)) = toField (LazyByteString.toStrict (UUID.toByteString uuid))

instance FromField PlanIdBlob where
  fromField field = do
    bytes <- fromField field
    case UUID.fromByteString (LazyByteString.fromStrict bytes) of
      Just uuid | ByteString.length bytes == 16 -> Ok (PlanIdBlob (PlanId uuid))
      _ -> returnError FromField.ConversionFailed field "plan id is not a 16-byte UUID"

insertInvite :: AccountsDb -> TokenHash -> IO ()
insertInvite db (TokenHash codeHash) =
  withAccounts db $ \conn ->
    execute conn "INSERT INTO invites (code_hash, created_at) VALUES (?, datetime('now'))" (Only codeHash)

redeemInvite :: AccountsDb -> TokenHash -> Username -> PasswordHash -> ZoneName -> IO (Either SignUpRejection AccountId)
redeemInvite db (TokenHash codeHash) (Username name) passwordHash zone =
  withAccounts db $ \conn -> withImmediateTransaction conn $ do
    openInvites <- query conn "SELECT 1 FROM invites WHERE code_hash = ? AND redeemed_by IS NULL" (Only codeHash)
    sameName <- query conn "SELECT 1 FROM accounts WHERE username = ?" (Only name)
    case (openInvites :: [Only Int64], sameName :: [Only Int64]) of
      ([], _) -> pure (Left InviteInvalid)
      (_, _ : _) -> pure (Left UsernameTaken)
      (_ : _, []) -> do
        let Argon2Cost {iterations, memoryKiB, parallelism} = cost passwordHash
        execute
          conn
          "INSERT INTO accounts \
          \(username, argon2_iterations, argon2_memory_kib, argon2_parallelism, salt, digest, created_at, time_zone, revision) \
          \VALUES (?, ?, ?, ?, ?, ?, datetime('now'), ?, 0)"
          (name, toInt64 iterations, toInt64 memoryKiB, toInt64 parallelism, salt passwordHash, digest passwordHash, ZoneColumn zone)
        accountId <- lastInsertRowId conn
        execute conn "UPDATE invites SET redeemed_by = ? WHERE code_hash = ?" (accountId, codeHash)
        pure (Right (AccountId accountId))
  where
    toInt64 = fromIntegral :: Word32 -> Int64

lookupCredentials :: AccountsDb -> Username -> IO (Maybe (AccountId, PasswordHash))
lookupCredentials db (Username name) =
  withAccounts db $ \conn -> do
    rows <-
      query
        conn
        "SELECT id, argon2_iterations, argon2_memory_kib, argon2_parallelism, salt, digest \
        \FROM accounts WHERE username = ?"
        (Only name)
    pure $ case rows of
      [(accountId, iterations, memoryKiB, parallelism, saltValue, digestValue)] ->
        Just
          ( AccountId accountId,
            PasswordHash
              { cost =
                  Argon2Cost
                    { iterations = fromInt64 iterations,
                      memoryKiB = fromInt64 memoryKiB,
                      parallelism = fromInt64 parallelism
                    },
                salt = saltValue,
                digest = digestValue
              }
          )
      _ -> Nothing
  where
    fromInt64 = fromIntegral :: Int64 -> Word32

insertSession :: AccountsDb -> TokenHash -> AccountId -> UTCTime -> IO ()
insertSession db (TokenHash tokenHash) (AccountId accountId) now =
  withAccounts db $ \conn ->
    execute
      conn
      "INSERT INTO sessions (token_hash, account_id, created_at, last_seen) VALUES (?, ?, ?, ?)"
      (tokenHash, accountId, InstantColumn now, InstantColumn now)

lookupSession :: AccountsDb -> TokenHash -> IO (Maybe (AccountId, Username, ZoneName, SessionTimes))
lookupSession db (TokenHash tokenHash) =
  withAccounts db $ \conn -> do
    rows <-
      query
        conn
        "SELECT sessions.account_id, accounts.username, accounts.time_zone, sessions.created_at, sessions.last_seen FROM sessions \
        \JOIN accounts ON accounts.id = sessions.account_id WHERE sessions.token_hash = ?"
        (Only tokenHash)
    pure $ case rows of
      [(accountId, name, ZoneColumn zone, InstantColumn started, InstantColumn seen)] ->
        Just (AccountId accountId, Username name, zone, SessionTimes started seen)
      _ -> Nothing

-- The last-seen of a session only moves forward
touchSession :: AccountsDb -> TokenHash -> UTCTime -> IO ()
touchSession db (TokenHash tokenHash) now =
  withAccounts db $ \conn ->
    execute conn "UPDATE sessions SET last_seen = ? WHERE token_hash = ? AND last_seen < ?" (InstantColumn now, tokenHash, InstantColumn now)

deleteSession :: AccountsDb -> TokenHash -> IO ()
deleteSession db (TokenHash tokenHash) =
  withAccounts db $ \conn ->
    execute conn "DELETE FROM sessions WHERE token_hash = ?" (Only tokenHash)

deleteExpiredSessions :: AccountsDb -> SessionPolicy -> UTCTime -> IO ()
deleteExpiredSessions db policy now =
  withAccounts db $ \conn ->
    execute
      conn
      "DELETE FROM sessions WHERE last_seen <= ? OR created_at <= ?"
      (InstantColumn (seenAtOrBefore cutoffs), InstantColumn (startedAtOrBefore cutoffs))
  where
    cutoffs = expiryCutoffs policy now

-- The new password takes effect and every session of the account ends, with no new session started.
-- Used by the admin reset-password command, which has no caller to hand a token to.
setPasswordEndingSessions :: AccountsDb -> AccountId -> PasswordHash -> IO ()
setPasswordEndingSessions db (AccountId owner) passwordHash =
  withAccounts db $ \conn -> withImmediateTransaction conn $ do
    writePasswordHash conn owner passwordHash
    execute conn "DELETE FROM sessions WHERE account_id = ?" (Only owner)

-- The new password takes effect, every session of the account ends and one new session starts, in one step
replacePassword :: AccountsDb -> AccountId -> PasswordHash -> TokenHash -> UTCTime -> IO ()
replacePassword db (AccountId owner) passwordHash (TokenHash newTokenHash) now =
  withAccounts db $ \conn -> withImmediateTransaction conn $ do
    writePasswordHash conn owner passwordHash
    execute conn "DELETE FROM sessions WHERE account_id = ?" (Only owner)
    execute
      conn
      "INSERT INTO sessions (token_hash, account_id, created_at, last_seen) VALUES (?, ?, ?, ?)"
      (newTokenHash, owner, InstantColumn now, InstantColumn now)

writePasswordHash :: Connection -> Int64 -> PasswordHash -> IO ()
writePasswordHash conn owner passwordHash =
  let Argon2Cost {iterations, memoryKiB, parallelism} = cost passwordHash
   in execute
        conn
        "UPDATE accounts SET argon2_iterations = ?, argon2_memory_kib = ?, argon2_parallelism = ?, salt = ?, digest = ? WHERE id = ?"
        (fromIntegral iterations :: Int64, fromIntegral memoryKiB :: Int64, fromIntegral parallelism :: Int64, salt passwordHash, digest passwordHash, owner)

-- Whether an accepted write changed the account revision. An unchanged write is the
-- repeated creation of a plan the account already has, with the same name.
data WriteEffect = WriteChanged | WriteUnchanged
  deriving (Eq, Show)

data WorkingResult rejection
  = WorkingDone Int64
  | WorkingRepeat Int64
  | WorkingStale Int64
  | WorkingRejected rejection Int64
  deriving (Eq, Show)

-- The key is looked up before the version. A stored key returns its revision and
-- does not run the command. A new key is applied only when expected is the current revision.
-- A refusal is not stored.
commitWorkingCommand ::
  AccountsDb ->
  AccountId ->
  Text ->
  Int64 ->
  (Connection -> IO (Either rejection WriteEffect)) ->
  IO (WorkingResult rejection)
commitWorkingCommand db (AccountId owner) key expected mutate =
  withAccounts db $ \conn -> withImmediateTransaction conn $ do
    stored <- query conn "SELECT revision FROM command_receipts WHERE account_id = ? AND idempotency_key = ?" (owner, key)
    case stored of
      [Only revision] -> pure (WorkingRepeat revision)
      _ -> do
        current <- currentRevision conn owner
        if expected /= current
          then pure (WorkingStale current)
          else mutate conn >>= \case
            Left rejection -> pure (WorkingRejected rejection current)
            Right effect -> do
              revision <- case effect of
                WriteChanged -> bumpRevision conn owner
                WriteUnchanged -> pure current
              execute
                conn
                "INSERT INTO command_receipts (account_id, idempotency_key, revision) VALUES (?, ?, ?)"
                (owner, key, revision)
              pure (WorkingDone revision)

createPlan :: AccountsDb -> AccountId -> PlanId -> PlanName -> IO (Either CreatePlanRejection ())
createPlan db owner planId name =
  withAccounts db $ \conn -> withImmediateTransaction conn $
    finishAccountWrite conn owner (createPlanOn conn owner planId name)

createPlanOn :: Connection -> AccountId -> PlanId -> PlanName -> IO (Either CreatePlanRejection WriteEffect)
createPlanOn conn (AccountId owner) planId (PlanName name) = do
  existing <- query conn "SELECT account_id, name FROM plans WHERE id = ?" (Only (PlanIdBlob planId))
  case existing of
    [] -> do
      execute
        conn
        "INSERT INTO plans (id, account_id, name, created_at) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))"
        (PlanIdBlob planId, owner, name)
      pure (Right WriteChanged)
    -- Retrying the same creation is accepted; anything else claiming the id is refused
    [(existingOwner, existingName :: Text)] | existingOwner == owner && existingName == name -> pure (Right WriteUnchanged)
    _ -> pure (Left PlanIdTaken)

renamePlan :: AccountsDb -> AccountId -> PlanId -> PlanName -> IO (Either RenamePlanRejection ())
renamePlan db owner planId name =
  withAccounts db $ \conn -> withImmediateTransaction conn $
    finishAccountWrite conn owner (renamePlanOn conn owner planId name)

renamePlanOn :: Connection -> AccountId -> PlanId -> PlanName -> IO (Either RenamePlanRejection WriteEffect)
renamePlanOn conn (AccountId owner) planId (PlanName name) = do
  execute conn "UPDATE plans SET name = ? WHERE id = ? AND account_id = ?" (name, PlanIdBlob planId, owner)
  renamed <- changes conn
  pure (if renamed == 1 then Right WriteChanged else Left UnknownPlan)

setAccountTimeZone :: AccountsDb -> AccountId -> ZoneName -> IO ()
setAccountTimeZone db owner zone =
  withAccounts db $ \conn -> withImmediateTransaction conn $ do
    setAccountTimeZoneOn conn owner zone
    void (bumpRevision conn (accountInt owner))

setAccountTimeZoneOn :: Connection -> AccountId -> ZoneName -> IO ()
setAccountTimeZoneOn conn (AccountId owner) zone =
  execute conn "UPDATE accounts SET time_zone = ? WHERE id = ?" (ZoneColumn zone, owner)

-- Nothing clears the plan's override except a call that passes Nothing. False means the account has no such plan.
setPlanTimeZone :: AccountsDb -> AccountId -> PlanId -> Maybe ZoneName -> IO Bool
setPlanTimeZone db owner planId override =
  withAccounts db $ \conn -> withImmediateTransaction conn $ do
    found <- setPlanTimeZoneOn conn owner planId override
    when found (void (bumpRevision conn (accountInt owner)))
    pure found

setPlanTimeZoneOn :: Connection -> AccountId -> PlanId -> Maybe ZoneName -> IO Bool
setPlanTimeZoneOn conn (AccountId owner) planId override = do
  execute conn "UPDATE plans SET time_zone = ? WHERE id = ? AND account_id = ?" (fmap ZoneColumn override, PlanIdBlob planId, owner)
  (== 1) <$> changes conn

listPlans :: AccountsDb -> AccountId -> IO [PlanSummary]
listPlans db account = snd <$> listPlansAt db account

listPlansAt :: AccountsDb -> AccountId -> IO (Int64, [PlanSummary])
listPlansAt db (AccountId owner) =
  withAccounts db $ \conn -> withImmediateTransaction conn $ do
    revision <- currentRevision conn owner
    rows <- query conn "SELECT id, name, created_at, time_zone FROM plans WHERE account_id = ? ORDER BY created_at, id" (Only owner)
    pure
      ( revision,
        [ PlanSummary planId (PlanName name) createdAt (fmap (\(ZoneColumn zone) -> zone) override)
        | (PlanIdBlob planId, name, createdAt :: Text, override) <- rows
        ]
      )

readAccount :: AccountsDb -> AccountId -> IO (Maybe (Username, ZoneName, Int64))
readAccount db (AccountId owner) =
  withAccounts db $ \conn -> do
    rows <- query conn "SELECT username, time_zone, revision FROM accounts WHERE id = ?" (Only owner)
    pure $ case rows of
      [(name, ZoneColumn zone, revision)] -> Just (Username name, zone, revision)
      _ -> Nothing

finishAccountWrite :: Connection -> AccountId -> IO (Either rejection WriteEffect) -> IO (Either rejection ())
finishAccountWrite conn owner action = action >>= \case
  Left rejection -> pure (Left rejection)
  Right WriteUnchanged -> pure (Right ())
  Right WriteChanged -> void (bumpRevision conn (accountInt owner)) >> pure (Right ())

currentRevision :: Connection -> Int64 -> IO Int64
currentRevision conn owner = do
  rows <- query conn "SELECT revision FROM accounts WHERE id = ?" (Only owner)
  pure $ case rows of
    [Only revision] -> revision
    _ -> 0

bumpRevision :: Connection -> Int64 -> IO Int64
bumpRevision conn owner = do
  execute conn "UPDATE accounts SET revision = revision + 1 WHERE id = ?" (Only owner)
  currentRevision conn owner

accountInt :: AccountId -> Int64
accountInt (AccountId owner) = owner

planIsOwnedBy :: AccountsDb -> AccountId -> PlanId -> IO Bool
planIsOwnedBy db (AccountId owner) planId =
  withAccounts db $ \conn -> do
    rows <- query conn "SELECT 1 FROM plans WHERE id = ? AND account_id = ?" (PlanIdBlob planId, owner)
    pure (not (null (rows :: [Only Int64])))

-- Deletes the account and everything this database holds about it, in one transaction. What the account has
-- elsewhere is dealt with by beforeCommit, which runs inside the transaction once the rows are gone: if it
-- throws, or the commit fails, the rows are all still there.
deleteAccount :: AccountsDb -> Username -> (AccountId -> IO a) -> IO (Either DeleteAccountRejection (RowsDeleted, a))
deleteAccount db (Username name) beforeCommit =
  withAccounts db $ \conn -> withImmediateTransaction conn $ do
    found <- query conn "SELECT id FROM accounts WHERE username = ?" (Only name) :: IO [Only Int64]
    case found of
      [Only accountId] -> do
        invites <- deleteRows conn "DELETE FROM invites WHERE redeemed_by = ?" accountId
        _ <- deleteRows conn "DELETE FROM command_receipts WHERE account_id = ?" accountId
        plans <- deleteRows conn "DELETE FROM plans WHERE account_id = ?" accountId
        sessions <- deleteRows conn "DELETE FROM sessions WHERE account_id = ?" accountId
        _ <- deleteRows conn "DELETE FROM accounts WHERE id = ?" accountId
        elsewhere <- beforeCommit (AccountId accountId)
        pure (Right (RowsDeleted {sessionsDeleted = sessions, plansDeleted = plans, invitesDeleted = invites}, elsewhere))
      _ -> pure (Left NoSuchAccount)
  where
    deleteRows conn statement accountId = do
      execute conn statement (Only accountId)
      changes conn
