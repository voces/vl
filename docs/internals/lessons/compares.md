# Lessons: `==`, hashes and keys

Read before changing `==`, map keys, `has`, or the walk that compares recursive values. Pages: [`deep-compares.md`](../../architecture/core/deep-compares.md), [`union-compares.md`](../../architecture/core/union-compares.md), [`identity-keys.md`](../../architecture/core/identity-keys.md), [`containers.md`](../../architecture/core/containers.md).

## The rule and who decides

- `==` compares two parts at the types that their places say. `overlaps.vl:namesPart` parts a `new` type from its base; `areOfOne` alone says when two parts are compared by content; `overlaps.vl:between` decides for two unions.
- `==` has to be transitive. A walk of over 20,000 calls joins equal values into classes (`tracks.vl`), and a rule that isn't transitive gives a wrong `true` there without a word. The one exception, empty lists that a place hides (E3.1b), switches the walk to exact pairs (`equals.vl:mayLink`).
- The answer is the same before and past a test. Each side that is not written out goes back to its type from before the test where names in it differ (`equality.vl:asNamed`), whatever the other side is.
- The function that compares two values is named by the types of their variables, not by `Value.ty`. A side that got another type with no new variable needs a retag (`equals.vl:bothAre`).
- A part read past a test at its base keeps its `new` type in `Value.named`, as a value of a `new` type over several does, so choices, new lists and deliveries keep it too. Don't add a second holder that only `==` reads: it is lost at the first step in between.
- A field read past a test may come from several records, one of which has it only in a value of the program (`{ b: i32 }` with an extra `v`). `Value.also.each` has each; a test of the record then says which, and refuses where nothing tells.
- `areShownApart` also answers for types without names (`x == y` past `x is i32 && y is string` is false, not refused).
- `overlaps.vl:overlap` is for refusals on written types. "Never equal" is `canBeEqual`. Mixing them gives a silent `false`.
- What a part stores has no literals and no `new` names, so a rule for members of a union must not use them, or `a == b` and `[a] == [b]` differ. A `new` type has to meet its base in any relation between a storage and a written type.
- A storage never tells which member of a union a stored part is. `unions.vl:memberFor` decides it by type; where it can't, refuse.
- A pair of members counts only if no common member takes both (`fits.vl:stands(...) != NO`).
- "One type fits the other" is not "one object may be of both types". `==` between identity sets asks the second (`overlaps.vl:mayBeOne`).
- A constant is compared as the `new` type beside it: `Beside.told` beside `at`. `Value.constants` marks a choice of constants. A value copied under another operand goes through `values.vl:writtenLike`, or the mark is lost, as at `??` and `!`.
- For a side written in place, `beside.vl:besideMade` says per part which type to make it at. Never build the right side at the left side's type: a computed 300 becomes 44. Never retype the arms of `??` to make a compare work.
- `Made.exact` is read by arguments, results and `??` too. Knowing more there can refuse programs without any `==`.
- What comes from a choice needs all its arms or nothing (`Value.arms`).

## The walk

- All parameters of a function are added before its first statement.
- A walk that replaces calls takes the parts in exactly the order of the calls. Plain fields go before links by type (`equals.vl:holdsItself`), in every compare function.
- What a hash is cut by comes from the value alone. Keys inside keys share the one count of the outer hash, and a compare of a key saves and restores the outer variables.
- A name of a shared function holds all that its body depends on (`glance.vl:equalKey`: own and known type). A helper made per type takes `kindsAt(t)[0]`, as `equalOf` does, or builds from the cache differ; only `other-builds.vl` finds that.
- Everything that pushes a pair costs about 100 ns, so wide lists take their size before they begin.
- A compare that starts at a map, set or list sets `Mode.strict` from `haveOtherNumbers`. Only records restore it by themselves.
- The `ref.eq` shortcut needs a proof that both types show the same (`overlaps.vl:showAlike`); unknown is a no.
- A cast to a layout type makes the whole program compare literal texts by content.

## Cost

- Anything computed for each `==` between unions multiplies by the pairs of members. `areOfOne` per pair cost 6% of the self-build; `partsDiffer` asks once per member.
- Past 9 pairs a place calls one function for the two unions, which answers exactly as the code in place. Any difference between two compilers there is a fault, so no model is needed.

## Keys

- `IdentityMap` and `IdentitySet` number record keys in a hidden field; lists, maps, sets, functions and `flat` records are found by a scan.
- In a plain `Map` a key that changed is still found up to 8 entries and lost from 9 on. Test with more than 8.
- Ask `isObjectKey` before looking into a key, compare forms of map nodes with `isOneForm`, and search for lists of forms (`["list", "map", "record"]`) when a container learns something new.

## Generated programs for `==`

- The best search takes random types, mixes literals with names, and compares with master.
- Try constant × {direct, `if` arm, `match` arm, beside null, beside a typed arm, through `??` and `!`} × {bare, field, element}.
- Two maps of different layouts in one list: a single one passes by luck. Two views of one storage: an object at two views answers as an equal copy does.
- Random linked graphs with cycles and back links; trees alone find nothing. Run them on a compiler built with the limits set to 2 to 5, and with the normal limits too.
- After `const w: U = e`, `w == e` is true. Transitivity over three values of one union finds what pairs don't.
