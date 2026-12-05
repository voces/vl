## Types & semantics

- **A wider record arm reaches a narrower arm by row layout, never by a copy (coordinator ruled,
  2026-12-05; proposal `arm-lead`).** A box of `R | string` delivered into `P | string` must read
  as `P` where `R` is wider. The fix is the row layout: `R`'s row leads with its widest delivered
  arm, so `R` is a WasmGC subtype of it. Where no arm is widest, the box keeps `R`'s own tag and
  is read by width. A copy on delivery was refused: records take field stores, so a copy loses a
  write through the other name, which is a wrong value by construction. Found while closing a
  silent value the U6c architecture review reported. Depth was not the cause; a non-prefix field
  order was.
