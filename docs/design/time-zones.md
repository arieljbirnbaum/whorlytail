# Time zones

Decisions of 2026-12-02. Zone logic is Haskell. Cycle boundaries in the spec are the linear order
`Instant`.

## Dates carry their zone

A date in the core is a `DateTime`:

- `Fixed Zoned`: an instant (a `UTCTime`) with the zone it is shown in. Past events and anything
  agreed to the second.
- `Wall LocalTime ZoneName`: a wall-clock time in a zone, which names an instant only once the
  zone's rules are applied (`resolve`). Future dates, which should follow the zone's rules even if
  they change.

`Zoned` has no `Eq` or `Ord`. Two values at one moment in different zones are the same instant
written two ways, so they are compared with `atOrBefore` and `sameMoment`.

## Defaults come from a cascade

Objects do not own dates; they hold the zone new dates start in. Each level can override the one
outside it, and the innermost level that is set wins:

1. App settings: the user's zone as the client app knows it. **A client concern**: it lives in the
   client's settings, the server never stores it, and the server's own clock and UTC play no role.
2. Account: required. Set at `signUp` and changed through the profile.
3. Plan: optional override.
4. Calendar or track: not modelled yet.

Goals and backlogs take their plan's zone. `effectiveZone account [plan, calendar, ...]` is the
cascade (`Whorlytail.Time.Zone`). A new level is one more element of the list, so adding calendars
or tracks changes no existing code. The plan listing reports both the plan's own override
(`timeZone`, null when unset) and the zone that applies (`effectiveTimeZone`).

## Zone names

Zones are validated against the tz database bundled in the pinned `tzdata` package, never the
system's zoneinfo. The pinned versions (`tz`, `tzdata`) are in `core/whorlytail-core.cabal`, so a
name is valid or not the same way on every machine and in every test run. `ZoneName` can only be
made by `parseZoneName`; names are matched exactly (case, no padding) and include the database's
legacy link names such as `US/Pacific`. A test checks that every name in the current bundle
round-trips, including `US/Pacific`.

Updating the database is a deliberate change of the pinned version. A pin bump uses a tzdata
build that includes the backward links. The pre-1970 backzone is out of scope. IANA is assumed
to keep retired names as backward links and not to rewrite the rules for past times, at the same
level a SQLite update is assumed not to drop `SELECT`. A retired name stays resolvable as a
backward link. If a stored name ever fails to resolve, that is still an internal error, not a
client error, but no check is added for it. There is no committed list of historical names, and
no CI test that compares pins.

## Wall-clock times and DST

`resolve` follows RFC 5545 and JSCalendar:

- A time in a gap (skipped by a forward transition) uses the offset from before the transition,
  so it lands after the gap: 02:30 in Berlin on 2026-03-29 is 01:30 UTC, shown as 03:30.
- An ambiguous time (repeated by a backward transition) is its first occurrence: 02:30 in Berlin
  on 2026-10-25 is 00:30 UTC.

The web client resolves `Wall` times by the same rule in the zone each one names, never the
browser's zone (`web/src/domain/time.ts`). It uses the browser's tz data. A zone that data does
not know is read as UTC, with a warning in the console.

The date picker is meant to warn about gaps and ask about ambiguous times; the rule is for what
the picker cannot ask, such as recurrences.

## Server API

- `signUp` requires `timeZone`. A name the database does not know is refused as `timeZoneInvalid`
  (HTTP 400, `{"rejected": "timeZoneInvalid"}`); a missing field is a malformed request.
- `{"profile": {"command": "setTimeZone", "timeZone": ...}}` changes the account's zone, with the
  same refusal. `{"profile": {"query": "account"}}` returns `username` and `timeZone`.
- `{"plans": {"command": "setPlanTimeZone", "plan": ..., "timeZone": ...}}` sets the plan's
  override and `clearPlanTimeZone` removes it. A plan that is not the caller's is `unknownPlan`
  (404), as for renaming.
- The accounts database is now versioned (`PRAGMA user_version`, as the plan databases are). Version
  2 adds `accounts.time_zone` (not null, no default) and `plans.time_zone` (null means no override).
  SQLite cannot add a not-null column without a default, so the table is rebuilt, which is only
  possible while there are no accounts: with accounts present the server refuses to start with
  `AccountsWithoutTimeZone`, and leaves the database as it was. No zone is invented for them.
