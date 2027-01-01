// Records and lists that an exported function gives to JavaScript, read there in place
// (docs/architecture/js-embed.md, "Live objects"). TypeScript, not VL: it tests what JavaScript sees.
//
//   1. Every kind of field, and that a read gives the value of that moment.
//   2. One record is one object at each type, in and out of fields and lists.
//   3. What JavaScript may not do: write, or hand over an object of its own.
//   4. Copies: a spread, `JSON.stringify`, `structuredClone`.
//   5. The slot for the object stays out of what the program itself does with a record.
//   6. The `null` of a union that the program has in a box is `null`, and goes back in.
//   7. A program whose exports give no record or list has none of it.
//
// @test-timing native

import { test } from "node:test";
import { inspect } from "node:util";
import { load, readAbi } from "../../runtime/loader.js";
import { assertEq, binaryen, build, SKIP } from "./support/vl.ts";

const GAME = `
type Pos = { x: f64, y: f64 }
type Shape = { r: i32 } | { w: string }
type Unit = {
  name: string, hp: i32, pos: Pos, target: Unit | null, kind: 1 | 2, big: i64, u: u32, ok: boolean, f: f32,
  maybe: i32 | null, word: "a" | "b" | null, note: string | null, tags: string[], ns: i32[], bs: boolean[], grid: f64[][],
  bytes: u8[], near: (Unit | null)[], m: Map<string, i32>, shape: Shape, act: (x: i32) => i32,
}
function make(i: i32): Unit {
  return {
    name: "u\\{i}", hp: 100 + i, pos: { x: i as f64, y: 2.0 }, target: null, kind: 1, big: 5000000000, u: 4294967295,
    ok: i % 2 == 0, f: 0.5, maybe: if i == 1 { null } else { i }, word: if i == 0 { "b" } else { null }, note: null,
    tags: ["p", "q\\{i}"], ns: [1, 2, i], bs: [true, false], grid: [[1.5], []], bytes: [1, 2, 3], near: [null], m: Map(),
    shape: { r: 1 }, act: (x) => x + i,
  }
}
const units: Unit[] = [make(0), make(1), make(2)]
units[0].target = units[1]
units[1].near.push(units[1])
units[2].target = units[2]
type Ring = { v: i32, a: Ring | null, b: Ring[] }
const ringed: Ring = { v: 1, a: null, b: [] }
ringed.a = ringed
ringed.b.push(ringed)
type Nest = Nest[]
export function ring(): Ring { return ringed }
export function nest(): Nest { return [[], [[]]] }
export function all(): Unit[] { return units }
export function hurt(u: Unit, by: i32) { u.hp -= by }
export function grow() { units.push(make(units.length)) }
export function first(): { hp: i32, pos: Pos } { return units[0] }
export function firstPos(): Pos { return units[0].pos }
export function count(us: Unit[]): i32 { return us.length }
export function aimed(u: Unit | null): Unit | null { return u?.target }
`;

const OPT = binaryen("wasm-opt");
if (OPT) process.env.VL_WASM_OPT ??= OPT;
const LEVELS = [[], ...(OPT ? [["-O"], ["-O3"]] : [])];

/** What `f` throws, as its name and message. */
const thrown = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    return `${(e as Error).name}: ${(e as Error).message}`;
  }
  return "nothing";
};
const refused = (what: string, f: () => unknown, has: string) => {
  const got = thrown(f);
  if (!got.includes(has)) throw new Error(`${what}: want an error with \`${has}\`, got ${got}`);
};

for (const flags of LEVELS) {
  const level = flags.join(" ");
  test(`live: a game's units ${level}`, { skip: SKIP }, async () => {
    const x = (await load(build(GAME, flags))).exports;
    const us = x.all();
    const u = us[0];
    assertEq([u.name, u.hp, u.kind, u.big, u.u, u.ok, u.f, u.maybe, u.word, u.note], ["u0", 100, 1, 5000000000n, 4294967295, true, 0.5, 0, "b", null], "fields");
    assertEq([us[1].maybe, us[1].word, us[1].target], [null, null, null], "null in fields");
    assertEq([[...u.tags], [...u.ns], [...u.bs], [...u.bytes], u.grid[0][0], u.grid[1].length], [["p", "q0"], [1, 2, 0], [true, false], [1, 2, 3], 1.5, 0], "lists in fields");
    assertEq(
      [us[0] === u, x.all() === us, u.target === us[1], u.pos === x.firstPos(), u.tags === u.tags, us[1].near[1] === us[1], us[2].target === us[2], us[0] === us[1]],
      [true, true, true, true, true, true, true, false],
      "one record is one object",
    );
    const less = x.first();
    assertEq([Object.keys(less), less === u, x.first() === less, less.pos === u.pos], [["hp", "pos"], false, true, true], "a record at a smaller type");

    x.hurt(u, 5);
    assertEq([u.hp, less.hp], [95, 95], "a field after the program wrote it");
    x.grow();
    assertEq([us.length, us[3].name, us.at(-1) === us[3], us[4], us[-1], us["1.5"], us["01"], us["1.0"], us.__proto__ === Array.prototype], [4, "u3", true, undefined, undefined, undefined, undefined, undefined, true], "a list after it grew");
    assertEq([x.count(us), x.aimed(u) === us[1], x.aimed(null)], [4, true, null], "live objects as arguments");

    assertEq(us.filter((v: { hp: number }) => v.hp < 102).map((v: { name: string }) => v.name), ["u0", "u1"], "filter and map");
    let sum = 0;
    for (const v of us) sum += v.pos.x;
    for (const [i, v] of us.entries()) sum += i * v.pos.x;
    us.forEach((v: { pos: { x: number } }) => sum += v.pos.x);
    assertEq(sum, 6 + 14 + 6, "loops");
    assertEq([Array.isArray(us), 1 in us, 9 in us, us.indexOf(us[2]), us.concat([1]).length, us.slice(1).length, Object.keys(us), Array.from(us).length], [true, true, false, 2, 5, 3, ["0", "1", "2", "3"], 4], "as an array");

    for (const [what, f] of Object.entries<() => unknown>({
      "a field": () => u.hp = 1,
      "a list's element": () => us[0] = us[1],
      push: () => us.push(us[1]),
      sort: () => us.sort(),
      "a list's length": () => us.length = 0,
    })) refused(what, f, "can't be changed from JavaScript: export a function that changes it");
    refused("a field's name that no field has", () => u.hpp = 1, "a vl record has no field `hpp`");
    refused("delete", () => delete u.hp, "Cannot delete");
    for (const [what, v] of Object.entries({ "a plain object": { hp: 1 }, "a copy": { ...u }, "a clone": structuredClone(u.pos), undefined, "a list": [u] })) {
      refused(what, () => x.hurt(v, 1), "not one this instance handed out");
    }
    for (const v of [u.pos, less, us]) refused("another type", () => x.hurt(v, 1), "handed out at a position of another type");
    refused("null", () => x.hurt(null, 1), "TypeError");
    const other = (await load(build(GAME, flags))).exports;
    refused("another instance's record", () => x.hurt(other.all()[0], 1), "not one this instance handed out");

    assertEq([{ ...u.pos }, JSON.stringify(u.pos), structuredClone(u.pos)], [{ x: 0, y: 2 }, '{"x":0,"y":2}', { x: 0, y: 2 }], "copies");
    assertEq([JSON.stringify(u.grid), structuredClone([...u.ns])], ["[[1.5],[]]", [1, 2, 0]], "copies of lists");
    refused("a clone of a list", () => structuredClone(us), "DataCloneError");
    assertEq([inspect(u.pos), inspect(u.ns)], ["{ x: 0, y: 2 }", "[ 1, 2, 0 ]"], "as Node prints them");
    x.hurt(u, 1);
    assertEq(inspect(less, { depth: 0 }), "{ hp: 94, pos: [Object] }", "as Node prints one again after a write");
    const ring = x.ring();
    assertEq(inspect(ring, { depth: Infinity }), "<ref *1> { a: [Circular *1], b: [ [Circular *1] ], v: 1 }", "as Node prints one that holds itself");
    const nest = x.nest();
    assertEq([nest.length, nest[1].length, nest[1][0].length], [2, 1, 0], "a list of lists of its own type");
  });
}

// The program reads its records in every way that a hidden field could show in.
const INSIDE = `
import { toJson } from "std:json"
type P = { x: i32, y: i32 }
type Named = { x: i32, y: i32, name: string }
type Odd = { __proto__: i32, constructor: i32, length: i32, toString: string }
type Box<T> = { v: T }
type Meters = new { m: f64 }
type Tree = { v: i32, kids: readonly Tree[] }
const origin: P = { x: 0, y: 0 }
const ps: P[] = [origin, { x: 1, y: 2 }]
const named: Named = { x: 3, y: 4, name: "n" }
const wide: { x: i32 }[] = [named, { x: 9 }]
const seen: IdentityMap<P, string> = IdentityMap()
const byValue: Map<P, i32> = Map()
export function points(): readonly P[] { return ps }
export function mixed(): { x: i32 }[] { return wide }
export function theNamed(): Named { return named }
export function odd(): Odd { return { __proto__: 1, constructor: 2, length: 3, toString: "s" } }
export function box(): Box<Box<i64>> { return { v: { v: 7 } } }
export function far(): Meters { return { m: 1.5 } as Meters }
export function tree(): Tree { return { v: 1, kids: [{ v: 2, kids: [] }] } }
export function fresh(): P { return { x: 5, y: 6 } }
export function nothing(): {} { return {} }
export function either(b: boolean): P | string { return if b { ps[0] } else { "s" } }
function fieldsOf<T>(): string {
  let names = ""
  for field f: F in T { names += f.name }
  return names
}
export function inside(): string {
  const a = ps[1]
  const b: P = { x: a.x, y: a.y }
  seen[a] = "a"
  seen[b] = "b"
  byValue[a] = 1
  byValue[b] = 2
  const text = toJson(a)
  const u: P | string = a
  const which = match u {
    P => "P"
    string => "string"
  }
  return "\\{a == b} \\{a === b} \\{seen[a] ?? "-"}\\{seen[b] ?? "-"} \\{byValue.length} \\{fieldsOf<P>()} \\{if text is string { text } else { "" }} \\{which} \\{wide[0].x + wide[1].x}"
}
`;

for (const flags of LEVELS) {
  test(`live: the slot stays out of the program ${flags.join(" ")}`, { skip: SKIP }, async () => {
    const x = (await load(build(INSIDE, flags))).exports;
    const want = 'true false ab 1 xy {"x":1,"y":2} P 12';
    assertEq(x.inside(), want, "before JavaScript saw a record");
    const ps = x.points();
    assertEq([ps[0] === ps[0], ps[1].y, ps[0] === ps[1]], [true, 2, false], "a readonly list, and a constant record");
    assertEq(x.inside(), want, "after it saw them");
    const mixed = x.mixed();
    assertEq([mixed.map((m: { x: number }) => m.x), Object.keys(mixed[0]), mixed[0] === mixed[0], mixed[0] === x.theNamed(), x.theNamed() === x.theNamed(), x.theNamed().name], [[3, 9], ["x"], true, false, true, "n"], "a list of records with more fields");
    const odd = x.odd();
    assertEq([Object.keys(odd), odd.__proto__, odd.constructor, odd.length, odd.toString], [["__proto__", "constructor", "length", "toString"], 1, 2, 3, "s"], "names that objects have");
    assertEq([x.box().v.v, x.far().m, x.tree().kids[0].v, x.tree().kids[0].kids.length, x.fresh() === x.fresh(), Object.keys(x.nothing())], [7n, 1.5, 2, 0, false, []], "other types");
    assertEq(typeof x.either(true), "object", "a union stays opaque");
  });
}

const NULLS = `
type U = { hp: i32 }
type V = { w: string }
type Mix = 1 | "a" | null
type Two = U | V | null
type Named = new (i32 | string | null)
type Holder = { named: Named, either: Named | boolean, m: Mix, t: Two, many: i32 | string | null, list: Mix[], fn: ((x: i32) => i32) | string | null, lists: U[] | U | null }
const u: U = { hp: 4 }
const h: Holder = { named: null as Named, either: null as Named, m: null, t: null, many: null, list: [1, null, "a"], fn: null, lists: null }
export function mix(k: i32): Mix { return if k == 0 { null } else if k == 1 { 1 } else { "a" } }
export function two(k: i32): Two { return if k == 0 { null } else if k == 1 { u } else { { w: "w" } } }
export function solid(): U | V { return u }
export function holder(): Holder { return h }
export function sayMix(x: Mix): string { return if x == null { "null" } else { "\\{x}" } }
export function sayTwo(x: Two): string { return match x { null => "null", U => "U\\{x.hp}", V => "V" } }
export function saySolid(x: U | V): string { return if x is U { "U" } else { "V" } }
export function sayNamed(x: Named): string { return if x == null { "null" } else { "some" } }
export function sayAny(x: boolean | string | null): string { return if x == null { "null" } else { "\\{x}" } }
`;

for (const flags of LEVELS) {
  test(`live: null in a union ${flags.join(" ")}`, { skip: SKIP }, async () => {
    const x = (await load(build(NULLS, flags))).exports;
    const h = x.holder();
    assertEq([x.mix(0), x.two(0), h.m, h.t, h.many, h.fn, h.lists, h.list[1], h.named, h.either], Array(10).fill(null), "a result, a field and an element");
    assertEq([x.mix(1), x.mix(2), x.two(1), h.list[0]].map((v) => typeof v), Array(4).fill("object"), "another value stays opaque");
    assertEq([x.sayMix(null), x.sayTwo(null), x.sayAny(null), x.sayNamed(null)], ["null", "null", "null", "null"], "null as an argument");
    assertEq([x.sayMix(x.mix(1)), x.sayMix(h.list[2]), x.sayTwo(x.two(1)), x.sayTwo(x.solid()), x.saySolid(x.two(2))], ["1", "a", "U4", "U4", "V"], "other values as arguments");
    refused("null where the type has none", () => x.saySolid(null), "TypeError");
    refused("undefined", () => x.sayMix(undefined), "not one this instance handed out");
  });
}

test("live: a program without such exports has none of it", { skip: SKIP }, () => {
  const names = (source: string) => WebAssembly.Module.exports(new WebAssembly.Module(new Uint8Array(build(source)))).map((e) => e.name);
  const none = Buffer.from(build("type P = { x: i32 }\nexport function f(p: P): i32 { return p.x }\n"));
  const abi = readAbi(new Uint8Array(none));
  assertEq([abi?.lives, none[none.indexOf("vl-abi") + 6]], [[], 1], "the lowest generation, and no live type");
  assertEq(names("type P = { x: i32 }\nexport function f(p: P): i32 { return p.x }\n"), ["f"], "its exports");
});
