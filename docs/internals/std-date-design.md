# `std:date` against Temporal, java.time, jiff/chrono and Go `time`

Written 2026-12-03 for the coordinator's ruling, before `std:date`'s API (PR #11548) is
frozen. Facts marked **(RUN)** were measured on the current seed.

**Where #11548 is right.** All five designs agree with it on a proleptic Gregorian calendar,
no leap seconds, ISO 8601 / RFC 3339 text, and strict construction: Temporal's
`{overflow: "reject"}`, java.time's `of()` and jiff's `Date::new` all refuse February 30th
rather than roll over. The error is a value, not an exception.

**Where it is wrong.**
- A bare `i64` of milliseconds is the shape every one of them moved away from. java.time,
  Temporal, jiff and Go each give an instant its own type, so a millisecond count, a nanosecond
  count and a day count cannot be added together.
- `UtcDate` names a zone in what is really a civil date-time. It also mixes date and time,
  which Temporal and java.time keep as separate types (`PlainDate`/`LocalDate`).
- Millisecond precision loses information. A host timestamp and an RFC 3339 fraction carry
  nanoseconds, and #11548 truncates them.

## 1. A distinct `Instant` type: yes

VL's brand does exactly this at zero cost. `type Instant = new i64` compiles to a bare i64,
and `Instant + Duration` is a check error: "operator '+' mixes Instant and Duration" **(RUN)**.
Comparison works within one brand **(RUN)**. A brand cannot cross a host boundary: "extern
`nowI` returns `Instant`, which cannot cross a host boundary" **(RUN)**. So the clocks stay
scalar externs, and `std:time` wraps them.

## 2. Precision: nanoseconds, and accept the range

- **The options.** Temporal stores a BigInt of nanoseconds. java.time and jiff store i64
  seconds plus i32 nanoseconds. Go's `Duration` and `UnixNano` are an i64 of nanoseconds.
- **The cost of each.** A seconds-plus-nanos pair is a record in VL, so every instant
  allocates. An i64 of nanoseconds is free but reaches only 1677-09-21 to 2262-04-11.
- **Why the range is acceptable.** An `Instant` is a machine timestamp, and nothing a clock
  produces leaves that range. Historical and far-future dates belong to the civil types
  below, which keep `std:date`'s full year range.

That split, an exact instant beside a civil date with a wide range, is Temporal's.

## 3. `Duration`, and Temporal's names: yes to both

- `Duration = new i64` of nanoseconds: exact elapsed time, java.time's `Duration` and Go's.
- A calendar span ("one month", java.time's `Period`, Temporal's months field, jiff's
  `Span`) is a different thing and stays out until a consumer asks.
- Names follow Temporal, because a JS-literate reader already knows them:
  - `Instant` (`new i64`, ns since the epoch) and `Duration` (`new i64`, ns);
  - `PlainDate` `{ year, month, day }`, `PlainTime` `{ hour, minute, second, nanosecond }`,
    and `PlainDateTime` `{ date: PlainDate, time: PlainTime }`, the last replacing `UtcDate`;
  - `toPlainDateTimeUtc(self: Instant): PlainDateTime` and
    `toInstantUtc(self: PlainDateTime): Instant | DateError`;
  - `toIsoUtc(self: Instant): string` and `parseInstant(self: string): Instant | DateError`;
  - `PlainDate`'s own `toIso`/`parsePlainDate`, for a date-only value.
- The `Utc` suffix stays meaningful forever: UTC is a fixed zone, so a later zoned variant
  gets a new name rather than a new meaning.

## 4. IANA time zones later: embedded tzdb in its own module

- **Host-provided does not fit the ABI.** An extern carries scalars only, so asking the host
  for "America/New_York" needs a new byte-carrying slot in every host. Browsers also expose
  zones only through `Intl`, one offset query per instant.
- **The other designs embed or read the data.** jiff (bundled for wasm), chrono-tz, the JRE
  and Go's `time/tzdata` all ship it themselves.
- **Recommendation: an embedded, compiled tzdb in a separate `std:tz`.** The cost lands only
  on importers, and the answer is equal on every host, which is `std:math`'s promise.
- **Its surface:** `TimeZone`, `timeZone(name): TimeZone | DateError`,
  `ZonedDateTime { instant, zone }`, and `inZone(self: Instant, z: TimeZone): ZonedDateTime`.
  The host's default zone can arrive later as a scalar extern answering an index into the embedded table, since a name cannot cross.
- None of the names in §3 changes.

**Locale formatting** (month names, `Intl`, CLDR) is out of scope for std.

## What changes in the merged `std:time`

Nothing breaks: `nowMillis(): i64` and `monotonicNanos(): i64` stay. They are the registry's
names, and glean declares `nowMillis` itself. The change is one additive wrapper: `now(): Instant`, documented as
having millisecond resolution until a host provides more. `monotonicNanos` stays raw (Go folds
a monotonic reading into `Time`; java.time and Temporal keep it apart, and so does VL), and its
difference becomes a `Duration` with one `as`.

## Recommendation

Rework #11548 to the §3 surface before it merges:
- `Instant` and `Duration` as i64-nanosecond brands;
- `PlainDate`, `PlainTime` and `PlainDateTime` as civil records with the full year range;
- the UTC conversions, and the ISO text for both kinds.

Add `now(): Instant` to `std:time` in the same PR. Leave time zones to a later `std:tz` with
an embedded tzdb.
