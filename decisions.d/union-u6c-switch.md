## A union box's retag is decided by the delivery's two types, not by its rep (coordinator ruled, 2026-12-05) — UNION lane 6, U6c

**Built (U6c switch, 2026-12-05).** The source type is the delivered node's checked type, not the
IR temp's: union boxes share one rep, so a temp made by rep alone is typed at that rep's own union
(`repTyOf`), which can name a type the box does not hold (`dead-coalesce-widens-member-at-delivery.vl`
read a `1 | "s"` box typed `i64 | string`). For the same reason the destination is the delivery's
declared type, never a rep's, and either type holding a hole or type variable decides nothing.
Each value is retagged at most once (`irBoxRetaggedAt`); a second application would be harmless
to the value, since each pair moves a tag the destination lacks onto one it holds, but not to the
code size. The map half takes the first destination map stored as the source member, which
closes D18550. The architecture review's PER-ROW verdict on the first draft (rep-derived
fallbacks, the retag written up to four times) is what these rules answer.
