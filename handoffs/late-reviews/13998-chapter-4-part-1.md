# #13998, new core chapter 4 part 1: second review of the last commit

Head ab43f8b2 (commit 25080906 against 1e139f78). Reviewer on Fable 5.2.
Probe: `tools/late-reviews/13998/overlapping_tags.test.vl` (put it in `tests/vl/core/`,
run with `vl test`; it prints what each union is stored as and how each list is delivered).

**Verdict: OK at 835f0727 (second head read here). Finding 1 below is fixed.**

## 1. A literal tells two records apart only where the two literal types can't hold the same value (blocks)

`tellOne` keeps every literal, so two members whose tag types differ as types form no group and get no box,
also where one value fits both tags. With `F = (i32) => i32`, `G = (string) => i32`:

| union | 1e139f78 | head |
|---|---|---|
| `{f: F, t: "a"} \| {f: G, t: "b"}` | box2 | record (meant) |
| `{f: F, t: "a" \| "b"} \| {f: G, t: "b"}` | box2 | record |
| `{f: F, t: string} \| {f: G, t: "b"}` | box2 | record |
| `{f: F, t: "a" \| "b"} \| {f: G, t: "b" \| "c"}` | box2 | record |
| `{f: F, t: "a" \| null} \| {f: G, t: "b" \| null}` | box2 | record |
| `{f: F, t: "a"[]} \| {f: G, t: "b"[]}` | box2 | record |
| `{f: F, t: 1} \| {f: G, t: i32}` | box2 | record |
| `{f: F, t: {t: "a" \| "b"}} \| {f: G, t: {t: "b"}}` | box2 | record |

In each of rows 2 to 8 a value can have a tag that both members allow (`t == "b"`, `null`, an empty list,
1), one layout, and no arm, so nothing says whether its `f` is an `F` or a `G`. Deliveries follow:
a `{f: F, t: "a" | "b"}[]` is read in place as a `readonly ({f: F, t: "a" | "b"} | {f: G, t: "b"})[]`
(refused at 1e139f78), and the same with `string` and with `"a"[]`.

Two members are told apart by a literal only where, at some field reached through records alone (no list,
map, set or nullable on the way), their types are sets of literals with no value in common. Everything else
has to group as before.

No program shows a wrong answer yet, since nothing tests a record for a union member before the part that
builds `is`; the fault is in what the layout promises that part.

## What held

- Known functions and arms: 70 deliveries and storages printed on both commits (`known_functions.test.vl`,
  `containers.test.vl`, `boxes.test.vl` beside the probe). Every row that changed is either the fault above
  or right: a record with a known function is now refused where the member has another function type
  (`[{f: k0, x}]` as `readonly ({x} | {f: G, x})[]` was read in place at 1e139f78), and a tagged record goes
  in place only where its tag names the member whose function type it has. A known function never goes
  into a box of two function types in place; `F[]` is no `readonly (F | G)[]`; a group reads in place only
  into a union with the same group.
- The repo's 14,406 single-file programs give the same output, byte for byte, on the head (ab43f8b2) as on
  the core of #13987: nothing on the surface reaches function values yet, so this run only shows that
  nothing already built moved.

## Second head, 835f0727

- The probe's rows: 2 to 7 and the nested `"a" | "b"` beside `"b"` are a box again, the three disjoint ones
  (`"a"` beside `"b"`, 1 beside 2, nested `"a"` beside `"b"`) one record, all seven deliveries refused.
- 27 more rows (`after_fix.test.vl`) on what the fix adds, chains and groups that a new member joins: a list of
  `a-F | b-G` (no arms) is refused as `readonly (a-F | b-G | ab-H)[]`, where the third member joins the
  two into one box; it is read in place as `readonly (a-F | b-G | c-G)[]`, where nothing joins. A member
  goes in place only into a union where it has the arm, or the lack of one, that it has at home. Two tags
  are apart when one field is (`(ab, a)` beside `(b, b)`), and not when each field overlaps.
- The 71 rows of the three other tables: two changed, both back to refused as at 1e139f78.
