## `std:date` (2026-12-03, #11298)

* **Its shape follows Temporal** (coordinator ruled, 2026-12-03, on the comparison in
  `docs/internals/std-date-design.md`): `Instant` and `Duration` are i64-nanosecond brands,
  and `PlainDate`/`PlainTime`/`PlainDateTime` are civil records. The `Utc`-suffixed
  conversions keep their meaning when time zones arrive, in a separate `std:tz`.
* **Its own module, with no host import** (coordinator ruling): an embedder doing date
  arithmetic supplies no clock. `std:time` imports it for `now`, not the other way round.
* **An `Instant` covers 1677 to 2262**, which is i64 nanoseconds: wide enough for any clock
  reading. A conversion outside it is a `"range"` `DateError` and arithmetic past it traps,
  never wraps. A `PlainDate` keeps the wide range (nine-digit years) because it is not an instant.
* **`plus`/`minus`/`since`, not operators**: a brand refuses `Instant + Duration` ("operator
  '+' mixes Instant and Duration") but accepts `Instant + Instant`, which means nothing, so
  the header points at the functions. `as` mints a brand from any module, so a caller holding
  nanoseconds writes `n as Instant`; only the millisecond conversions are exported.
* **Strict construction** (coordinator ruling): a field out of range is a `"range"` error,
  never a rollover. `toIso` writes a `PlainDate`'s fields as given and does not check them.
* **`DateError` follows `JsonError`/`Base64Error`**: `at` first, a literal-union `kind`, prose
  `msg`; `at` is 0 when no text was read, as `JsonError`'s is on render.
* **`toIsoUtc` writes three, six or nine fraction digits** (java.time's `Instant.toString`
  groups): milliseconds always, more only when present, and `parseInstant` reads every result
  back. Digits past nanoseconds are truncated, as `Date.parse` truncates past milliseconds.
* **`Iso` means the RFC 3339 profile plus expanded years**: the name people search for
  (JavaScript's `toISOString`); `-000000` is refused, as RFC 3339 and `Date.parse` refuse it.
* **The arithmetic is Hinnant's `days_from_civil`/`civil_from_days`** over floor division. The
  test's oracle is JavaScript's `Date` for the calendar and BigInt for the nanoseconds.
* **Admission**: D2's language-story clause, as the calendar half of #11298.
* **Three overflow behaviours, by where the value came from** (review): outside data (text,
  fields, epoch milliseconds) is a `"range"` `DateError`; arithmetic on in-range values
  (`plus`, `minus`, `since`, `durationFromMillis`) traps, since a union would force a match on
  `durationFromMillis(5000)`; `+` between two `Duration`s is the brand's own i64 add and wraps.
  The header names all three.
* **`toIso` traps on an invalid `PlainDate`**: every date std produces is valid, so an invalid
  one is a hand-built record, a bug; writing it would emit non-digits for a negative field.
* **`now` is the one name that can collide**: receiver overloading separates the self-first
  generic names (`plus`, `since`, `toIso`) from a caller's own, but a zero-argument `now` beside
  another `now` is a duplicate binding; the caller renames the import.
* **Importing `std:time` now carries `std:date`'s message strings**: unused functions are
  dropped but the data segment is not, so `import { nowMillis } from "std:time"` builds to
  about 4.3 KB against 2.2 KB for a hand-declared extern.
