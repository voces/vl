## Self-hosting & modules (Track H)

- **M5.3 numeric half done:** the 24 numeric intrinsics (`sqrt`, `min`, `clz`, `f64bits`, …) are no longer ambient; a read no import binds is refused naming `std:math`, and `vl check --fix` adds the import. Every file in the tree was migrated from the checker's own diagnostics.
