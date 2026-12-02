# Run on bluepine before a deploy, as the service user: python3 refuse-old-schema-with-accounts.py ACCOUNTS_DB
#
# A server that reaches schema version 2 gives every account a time zone, and cannot do that for accounts that
# already exist (Whorlytail.Accounts.Migrations: AccountsWithoutTimeZone). It would refuse to start, so the
# deploy stops here, before anything is installed. Exit 0 means the database is fine to deploy over.
import os
import sqlite3
import sys

FIRST_SCHEMA_VERSION_WITH_ZONES = 2

path = sys.argv[1]
if not os.path.exists(path):
    sys.exit(0)

db = sqlite3.connect("file:" + path + "?mode=ro", uri=True)
version = db.execute("PRAGMA user_version").fetchone()[0]
has_accounts_table = db.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'accounts'").fetchone() is not None
accounts = db.execute("SELECT COUNT(*) FROM accounts").fetchone()[0] if has_accounts_table else 0

if version < FIRST_SCHEMA_VERSION_WITH_ZONES and accounts > 0:
    sys.exit(
        "refusing to deploy: the accounts database is at schema version %d and has %d account(s), "
        "which cannot be given a time zone by the migration. Decide what happens to them first "
        "(deploy/bluepine/README.md)." % (version, accounts)
    )
