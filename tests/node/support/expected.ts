// Places where a type is expected, `‸` at the cursor, each with what completion offers of that type before
// the names in scope. Both cores answer them: `lsp_scope_completion.ts` and `lsp_core.ts`.

export const TYPES = `type P = { tag: string | null, name: string, age: i32 }
type A = { kind: "a", x: i32 }
type B = { kind: "b", y: i32 }
type Q = { p: P, n: i32 }
type D = "north" | "south" | "east-ish"
function take(p: P) { print(p.age) }
function go(n: i32, d: D) { print(n) }
function turn(self: i32, d: D) { print(self) }
`;

/** A record literal: the fields it lacks, required ones first. */
export const RECORD_PLACES: [string, string][] = [
  ["const p: P = { ‸ }", "name age tag"],
  ['const p: P = { name: "a", ‸ }', "age tag"],
  ['const p: P = { name: "a", a‸ }', "age tag"],
  ['const p: P = { ‸name: "a" }', "age tag"],
  ['const p: P = {\n  // the first\n  name: "a",\n  ‸\n}', "age tag"],
  ["take({ ‸ })", "name age tag"],
  ["function f(): P { return { ‸ } }", "name age tag"],
  ['const ps: P[] = [{ name: "a", age: 1 }, { ‸ }]', "name age tag"],
  ["const ps: P[] = []\nps.push({ ‸ })", "name age tag"],
  ["const q: Q = { n: 1, p: { ‸ } }", "name age tag"],
  ["let p: P | null = null\np = { ‸ }", "name age tag"],
  ["const u: A | B = { ‸ }", "kind x y"],
  ['const u: A | B = { kind: "a", ‸ }', "x"],
  ["const u: A | B = { y: 1, ‸ }", "kind"],
  // A field no member has rules none out.
  ["const u: A | B = { z: 1, ‸ }", "kind x y"],
  ["const n = 1\nprint({ ‸ })", ""],
];

const QUOTED = '"north" "south" "east-ish"';
const BARE = "north south east-ish";

/** A place of a literal type, inside the quotes and out. */
export const LITERAL_PLACES: [string, string][] = [
  ['const d: D = "‸"', BARE],
  ["const d: D = ‸", QUOTED],
  ['go(1, "‸")', BARE],
  ["go(1, ‸)", QUOTED],
  ["go(‸)", ""],
  ["const n = 1\nn.turn(‸)", QUOTED],
  ['function f(): D { return "‸" }', BARE],
  ['const ds: D[] = ["north", "‸"]', BARE],
  ['function f(d: D) { if d == "‸" { print(1) } }', BARE],
  ["function f(d: D) { if d == ‸ { print(1) } }", QUOTED],
  ["function f(d: D) { if d != no‸ { print(1) } }", QUOTED],
  ['function f(d: D) { if d is "‸" { print(1) } }', BARE],
  ['function f(d: D) { if d == "north" { return 1 } else if d == "‸" { return 2 }\n return 3 }', "south east-ish"],
  ['function f(u: A | B) { if u.kind == "‸" { print(1) } }', "a b"],
  ['const u: A | B = { kind: "‸" }', "a b"],
  ['const u: A | B = { y: 1, kind: "‸" }', "b"],
  ["function f(n: 1 | 2) { return n }\nf(‸)", "1 2"],
  ['const s = "x"\nprint(s == "‸")', ""],
];

/** The arms of a `match` on a `D`. */
export const MATCH_ARMS: [string, string][] = [
  ["‸", '"north" "south" "east-ish"'],
  ['"north" => print(1)\n‸', '"south" "east-ish"'],
  ['"north" => print(1)\n"‸"', "south east-ish"],
  ['"north" => { print("south") }\n"south" | ‸', '"east-ish"'],
  ['"s‸" => print(1)\n"north" => print(2)', "south east-ish"],
  ['"north" =>\n‸', ""],
];
