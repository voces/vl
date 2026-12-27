# #14009 (CORE-2, an index for names), head edb1821d: OK to merge once CI is green
Reviewer: Opus 5.6. Read: the whole diff. Every push to `Walk.names` goes through `bringIn`, `scoped` is the only place that takes names away, and `bind` hands on what the binding ahead hid.
- 5,000 files of tests/cases against master's core: the 601 that build give the same bytes; the 4,399 refused by both have the same first error (4,054 are "not built yet", so they say little).
- By hand: names hidden in nested blocks, loops with one and two names, arms and parameters, declared twice, used above their declaration, redeclared in an inner block: same as master's core and, where built, as today's.
