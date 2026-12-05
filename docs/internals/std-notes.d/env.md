## `std:env`

- **Which clause admits it.** ROADMAP row 30's slot (5), with `std:process`; see that
  section — the warrant, the missing consumer and the follow-up are the same ones.
- **Why there is no setter.** A setter changes what every later read in the program
  answers, including reads made by code that never asked. The rubric is critical of
  ambient/stateful APIs and this is the one place the criticism has a cheap answer: pass
  the value. Stated in the header too, because a caller meets the absence.
- **Why the signature is `string | IoError | null` and not the two-armed `string | null`
  the brief wrote.** A value that is SET but not UTF-8, or a name no environment can hold,
  would collapse to `null` and be indistinguishable from unset. That is the lossiness
  `pathExists` refuses when it turns only `ENOENT`/`ENOTDIR` into `false`, and the one
  `programArgs` refuses when a single non-UTF-8 argument fails the whole call. It still
  composes: `getEnv("HOME") ?? "none"` narrows to `string | IoError`, so the default-value
  idiom works without swallowing the error.
- **It reads `std:fs`'s errno cell.** `__fs_errno__` is shared with the filesystem floor,
  so `getEnv` reads it immediately after `__env_get__` and before anything else can fail.
  The same coupling `std:args` documents, and the reason both modules keep their own
  private `lastErrno` rather than importing one: exposing the cell would be a second error
  channel next to `IoError`.
- **`errnoName` was `std:fs`'s private `errName`.** Exporting it is what lets three modules
  answer with one `IoError` vocabulary instead of each growing an errno table — the
  alternative the brief forbids ("do not mint a second error type") applied one level down,
  to the reason string rather than to the type. Each module re-exports the SUBSET of codes
  it can actually answer with rather than all nine, because a re-export is a permanent
  promise: `std:process` never answers `ENOSPC`. `errnoName` returns a name AND a sentence
  (`"ENOENT (no such file or directory)"`), which under-promises against its name; a caller
  wanting the bare symbol for a structured log field has no route to it today.
