// A definitional interpreter for the VL subset in syntax.ts. Plain dynamic values, no
// representation decisions; each rule cites the spec section it implements. Three ways a
// run ends besides normal output: `Trap` (the spec says the program traps), `TypeFault`
// (a value reached a place its type forbids, so the checker accepted an unsound program
// or this interpreter is wrong) and `Unsupported` (outside the subset: no verdict).
// Kind: lib

import { readFileSync } from "node:fs";
import { type Expr, type FnDecl, lex, parse, Parser, type Stmt, type Ty, Unsupported } from "./syntax.ts";
import { treeKind, type T25Resolver, useJoin } from "./t25.ts";

export class Trap extends Error {}
export class TypeFault extends Error {}
// A constant that cannot take the width the oracle gave it. The checker types a literal
// from its later uses (T2.5), which a dynamic oracle cannot see, so this is no verdict.
export class LitFault extends Unsupported {}
type LetStmt = Extract<Stmt, { k: "let" }>;

// ── values ─────────────────────────────────────────────────────────────────────────
// i32 = JS number, i64 = bigint, f64/f32 = Flt, exact constant (E9.1, T2.4) = Lit.
export class Flt { v: number; w: 32 | 64; constructor(v: number, w: 32 | 64) { this.v = v; this.w = w; } }
// A float constant also carries its exact rational value `q` while it has one (E9.1).
// `radix` is 0, or the pattern width of the widest radix literal in the tree (32 or 64, T2.3).
// `wideDec`: the tree holds a decimal literal outside i32, which makes a radix tree i64-wide.
// `join`: the value of an `if` whose arms are constants. It adopts its use's type like a constant
// but is no part of an exact tree, since E9.1 does not list `if`.
// The value `if` and `match` nodes that are another join's arm value.
const nestedJoins = new WeakSet<object>();
export class Lit {
  wideDec = false;
  join = false;
  derived = false; // computed by an operator, not written
  lone = false; // a radix literal as written, not a tree of them (owner ruling 4.1 is about these)
  negLone = false; // a chain of negations over one such literal
  // A radix tree whose value depends on its width and that no use has fixed yet carries its
  // 64-bit reading too: `i` is the 32-bit one (ruling A: it computes at the use's width).
  w64: bigint | null = null;
  trap64 = false; // its 64-bit reading divides by zero
  countRadix = false; // its radix leaves are only shift counts, which choose no width (T2.3)
  longShift = false; // decimal, with a shift by 32 to 63 in it: an `i64` where no type is asked for (E6.2)
  ex: bigint | null = null; // a radix tree's exact value, its leaves their digits' values, where `i` is not
  arm: Expr | null = null; // a join's taken float constant arm, for an f32 peer to fold again (Q9)

  i: bigint | null;
  f: number | null;
  radix: number | boolean;
  q: [bigint, bigint] | null;
  constructor(i: bigint | null, f: number | null, radix: number | boolean, q: [bigint, bigint] | null = null) { this.i = i; this.f = f; this.radix = radix; this.q = q; }
}
export class Rec { f: Map<string, Val>; constructor(f: Map<string, Val>) { this.f = f; } }

// The f32 nearest the integer `n`, ties to even, rounded once (a double first would round twice).
function bigToF32(n: bigint): number {
  const m = n < 0n ? -n : n;
  if (m < 1n << 53n) return Math.fround(Number(n));
  const sh = BigInt(m.toString(2).length - 24), q = m >> sh, r = m - (q << sh), half = 1n << (sh - 1n);
  const up = r > half || (r === half && (q & 1n) === 1n);
  const v = Math.fround(Number((up ? q + 1n : q) << sh));
  return n < 0n ? -v : v;
}

// The 64-bit reading of an integer constant: its `w64` when the tree depends on its width.
function v64(l: Lit): bigint {
  if (l.trap64) throw new Trap("integer divide by zero");
  return l.w64 ?? l.i!;
}
function widthDep(l: Lit): boolean { return l.w64 !== null || l.trap64; }

// A read of a decimal `const` is its value written in place (T2.4), so its width is the value's,
// not its spelling's; a radix tree's read computes the tree at its own use, so it keeps it.
function constRead(l: Lit): Lit {
  if (l.radix || l.i === null || !l.wideDec) return l;
  const c = new Lit(l.i, l.f, l.radix, l.q);
  c.join = l.join;
  c.derived = l.derived;
  c.longShift = l.longShift;
  c.wideDec = l.longShift || l.i < BigInt(I32_MIN) || l.i > BigInt(I32_MAX);
  return c;
}
// `ident`: an `IdentityMap` or an `IdentitySet`, whose keys are one where `===` says so.
export class VMap { m = new Map<string, [Val, Val]>(); ident: boolean; constructor(ident = false) { this.ident = ident; } }
export class VSet { m = new Map<string, Val>(); ident: boolean; constructor(ident = false) { this.ident = ident; } }
const isSetName = (n: string) => n === "Set" || n === "IdentitySet";
// The type a container was built at (ruling 4.4): set where it is first delivered at a declared
// type; `is` on an empty container reads it.
const builtAt = new WeakMap<object, { t: Ty; env: Env }>();
// The nominal type a record was first delivered at, which an operator on an undeclared receiver
// dispatches by.
const brandOf = new WeakMap<Rec, string>();
// The named type a record was first delivered at, and the scope that named it (type-bound UFCS).
const namedAt = new WeakMap<Rec, { name: string; env: Env }>();
// An imported type's declaring module.
const tyDefHome = new WeakMap<TyDef, Env>();
// The record type each record value was last delivered at: the static type a union it reaches
// next was handed it at.
const deliveredAt = new WeakMap<object, string>();
// The union binding a record last entered, carried with the value: a function that hands it back
// unannotated leaves its static type unknown, yet it holds the arm it took there.
const unionAtOf = new WeakMap<object, { arm: string | undefined; ty: Ty; env: Env }>();

// Whether an `is` subject's static type has an integer arm, by subject node.
const intArmOf = new WeakMap<object, boolean>();
// The `i32`, `i64` and `f64` types among an `is` subject's static arms, by subject node (T3.3).
const intOwnArmsOf = new WeakMap<object, Set<string>>();
// The types flow has removed from a bare-name `is` subject before its test, by subject node: a
// statement `if x is T { … }` whose block always leaves removes `T` for the statements after it,
// and the `else` arm of `if x is T` removes it there. An integer literal set tests the members of
// the subject's type where it is tested (T3.3).
const isExcludedOf = new WeakMap<object, Ty[]>();

function scanIsFlow(body: Stmt[]): void {
  const leaves = (b: Stmt[]) => {
    const l = b[b.length - 1];
    return !!l && (l.k === "return" || l.k === "break" || l.k === "continue");
  };
  const tested = (c: Expr): { name: string; ty: Ty } | null =>
    c.k === "is" && !c.neg && c.e.k === "id" ? { name: c.e.name, ty: c.ty } : null;
  const without = (ex: Map<string, Ty[]>, name: string, ty: Ty) => new Map([...ex, [name, [...(ex.get(name) ?? []), ty]]]);
  const fresh = (f: FnDecl) => { if (Array.isArray(f.body)) stmts(f.body, new Map()); else expr(f.body, new Map()); };
  function stmts(b: Stmt[], ex0: Map<string, Ty[]>) {
    let ex = ex0;
    for (const x of b) {
      switch (x.k) {
        case "let": if (x.e) expr(x.e, ex); if (ex.has(x.name)) { ex = new Map(ex); ex.delete(x.name); } break;
        case "fn": fresh(x.fn); break;
        case "expr": {
          expr(x.e, ex);
          const t = x.e.k === "if" && !x.e.f ? tested(x.e.c) : null;
          if (t && x.e.k === "if" && leaves(x.e.t)) ex = without(ex, t.name, t.ty);
          // A write gives the name its stored type back.
          if (x.e.k === "assign" && x.e.target.k === "id" && ex.has(x.e.target.name)) { ex = new Map(ex); ex.delete(x.e.target.name); }
          break;
        }
        case "return": if (x.e) expr(x.e, ex); break;
        case "break": if (x.e) expr(x.e, ex); break;
        case "while": expr(x.c, ex); stmts(x.body, new Map()); break;
        case "forIn": expr(x.e, ex); stmts(x.body, new Map()); break;
        case "forRange": expr(x.a, ex); expr(x.b, ex); if (x.step) expr(x.step, ex); stmts(x.body, new Map()); break;
        case "type": case "import": case "continue": break;
      }
    }
  }
  function expr(e: Expr, ex: Map<string, Ty[]>) {
    switch (e.k) {
      case "is":
        if (e.e.k === "id" && ex.has(e.e.name)) isExcludedOf.set(e.e, ex.get(e.e.name)!);
        expr(e.e, ex);
        return;
      case "interp": for (const p of e.parts) if (typeof p !== "string") expr(p, ex); return;
      case "list": for (const x of e.items) expr(x, ex); return;
      case "obj": for (const f of e.fields) expr(f.e, ex); return;
      case "spread": case "un": case "member": case "as": expr(e.e, ex); return;
      case "bin": expr(e.l, ex); expr(e.r, ex); return;
      case "index": expr(e.e, ex); expr(e.i, ex); return;
      case "assign": expr(e.target, ex); expr(e.e, ex); return;
      case "incdec": expr(e.target, ex); return;
      case "call": expr(e.f, ex); for (const a of e.args) expr(a.e, ex); return;
      case "lambda": fresh(e.fn); return;
      case "if": {
        expr(e.c, ex);
        stmts(e.t, ex);
        const t = tested(e.c);
        if (e.f) stmts(e.f, t ? without(ex, t.name, t.ty) : ex);
        return;
      }
      case "block": case "lblock": stmts(e.body, ex); return;
      case "loop": stmts([e.s], new Map()); return;
      case "match": expr(e.e, ex); for (const a of e.arms) Array.isArray(a.body) ? stmts(a.body, new Map()) : expr(a.body, new Map()); return;
      default: return;
    }
  }
  stmts(body, new Map());
}

// Whether an operand node's static type is a two-width integer literal set.
const mixedSetOf = new WeakMap<object, boolean>();
// The instance-typed oracle's recorder (design note 2026-11-30-oracle-instance-typing.md): off
// unless `oracle.ts instances` asks, so the graded runs pay nothing.
// How many scopes hold a rebound place, so a place read looks only while one does.
let activePlaces = 0;
// A place's spelling, for a rebound deep-`is` subject: a name, a field of one, or an element at a
// constant or named index; null for anything else.
function placeKey(e: Expr): string | null {
  if (e.k === "id") return e.name;
  if (e.k === "member") { const b = placeKey(e.e); return b === null ? null : b + "." + e.name; }
  if (e.k === "index") {
    const b = placeKey(e.e);
    const i = e.i.k === "int" ? String(e.i.v) : e.i.k === "str" ? JSON.stringify(e.i.v) : e.i.k === "id" ? "@" + e.i.name : null;
    return b === null || i === null ? null : b + "[" + i + "]";
  }
  return null;
}
// The list type a literal of one numeric width was written at, read only by an `is` on it once
// it is empty and was never delivered at a declared type.
const literalBuilt = new WeakMap<object, Ty>();
// A matched deep `is`'s built copy, by its `is` node, for the then-branch's rebinding (S1).
const deepCopies = new WeakMap<object, { v: Val; conv?: boolean }>();
// Whether `body` may write through `subj`: an assignment or `++`/`--` whose place roots at it, or a
// method called on it. Read conservatively over the whole subtree.
function writesThrough(body: unknown, subj: Expr): boolean {
  const name = subj.k === "id" ? subj.name : null;
  if (!name) return true;
  const roots = (x: Expr | undefined): boolean => {
    for (let y = x; y;) {
      if (y.k === "id") return y.name === name;
      if (y.k === "member" || y.k === "index") y = y.e; else return false;
    }
    return false;
  };
  const walk = (n: unknown): boolean => {
    if (!n || typeof n !== "object") return false;
    if (Array.isArray(n)) return n.some(walk);
    const o = n as Record<string, unknown>;
    if (o.k === "assign" && roots(o.target as Expr)) return true;
    if (o.k === "incdec" && roots(o.target as Expr)) return true;
    if (o.k === "call" && (o.f as Expr | undefined)?.k === "member" && roots((o.f as Extract<Expr, { k: "member" }>).e)) return true;
    // An argument may be written by its callee.
    if (o.k === "call" && Array.isArray(o.args) && (o.args as { e: Expr }[]).some((a) => roots(a.e))) return true;
    return Object.values(o).some(walk);
  };
  return walk(body);
}
// The function types each lambda was delivered at (the table's lambda rows; recorded only then).
const deliveredAs = new WeakMap<object, Set<string>>();
export const instanceLog: { on: boolean; sites: { callee: string; key: string; site: string; obj: object; interp: Interp }[] } = { on: false, sites: [] };
// The declared type of an assignment target's receiver, kept when `freeze` evaluates it.
const frozenTy = new WeakMap<object, Ty>();
// An intersection's reduced type (T3.5), by the intersection.
const meetOf = new WeakMap<object, Ty>();
// The function value an adapter was made from: identity is the original's (A15).
const fnOrigin = new WeakMap<Fn, Fn>();
// A lambda that captures no local of an enclosing function is one function wherever it is
// evaluated (T8.4): each evaluation's value takes the first one's identity.
const lambdaOne = new WeakMap<FnDecl, Fn>();
// Whether lambda `fn` evaluated in `env` reads a binding of a scope below the module's; a name
// the lambda itself declares counts as a read, which only errs towards a new function.
function capturesLocal(fn: FnDecl, env: Env): boolean {
  const own = new Set(fn.params.map((p) => p.name));
  const seen = new Set<object>();
  let hit = false;
  const walk = (o: unknown): void => {
    if (hit || !o || typeof o !== "object" || seen.has(o)) return;
    seen.add(o);
    const r = o as Record<string, unknown>;
    if (r.k === "id" && typeof r.name === "string" && !own.has(r.name)) {
      for (let e: Env | null = env; e && e.parent?.parent; e = e.parent) {
        if (e.vars.has(r.name) || e.fns.has(r.name) || e.pending.has(r.name)) { hit = true; return; }
      }
    }
    for (const v of Array.isArray(o) ? o : Object.values(r)) walk(v);
  };
  walk(fn.body);
  return hit;
}
// `===`: the same record or list object, the same map or set storage (a handle shares it), the
// same function value (an adapter is its origin); `null` is itself (A15).
function sameRef(a: Val, b: Val): boolean {
  if ((a instanceof VMap && b instanceof VMap) || (a instanceof VSet && b instanceof VSet)) return a.m === b.m;
  if (a instanceof Fn && b instanceof Fn) return (fnOrigin.get(a) ?? a) === (fnOrigin.get(b) ?? b);
  return a === b;
}
// The key of `v` in `o`: its content, or for an identity container a number for the object that it is.
const objectIds = new WeakMap<object, number>();
let lastObject = 0;
function keyFor(o: Val, v: Val): string {
  if (!((o instanceof VMap || o instanceof VSet) && o.ident)) return keyOf(v);
  if (v === null) return "null";
  if (typeof v !== "object") throw new TypeFault("no identity: " + show(v));
  const at = v instanceof VMap || v instanceof VSet ? v.m : v instanceof Fn ? fnOrigin.get(v) ?? v : v;
  let id = objectIds.get(at);
  if (id === undefined) objectIds.set(at, id = ++lastObject);
  return "#" + id;
}
// holeLitKind's results, and how often a call found its answer cached.
const holeKindCache = new WeakMap<FnDecl, Map<string, string | null>>();
export const holeKindStats = { hit: 0, miss: 0, sameAsOther: 0, nonNull: 0 };
// How many block bodies the T2.5 pass read once, and how many it read again at a call because
// the answer depended on a hole argument.
export const t25Stats = { cached: 0, dynamic: 0 };
// T2.5's settled type per literal `let` (t25.ts), and the bodies the pass has read.
const t25Ty = new WeakMap<Stmt, string>();
const t25Done = new WeakSet<Stmt[]>();
// The field names of the record type a record was last delivered at, which an `is` reads.
const declaredFields = new WeakMap<object, Set<string>>();
// Records a binding holds: shared, so a delivery into a wider record type cannot rebuild their
// numbers in place; a read through each handle converts at that handle's type instead.
const held = new WeakSet<object>();
// Lists a binding holds: a `readonly` delivery of one is a view, not a rebuild.
const boundList = new WeakSet<object>();
// The function type each function value was last delivered at, canonical: its box's signature tag.
const deliveredFn = new WeakMap<object, string>();
// That type itself, with the scope it is read in.
const deliveredTy = new WeakMap<object, { t: Extract<Ty, { k: "fn" }>; env: Env }>();
// The empty `[]`, `Map()` or `Set()` a container was built from: the program's writes into it fix
// its element. A map's write is its key and value, as a `KV`.
const siteOf = new WeakMap<object, object>();
export class KV { k: Val; v: Val; constructor(k: Val, v: Val) { this.k = k; this.v = v; } }

// A container write in the program text: `recv.push(x)`, `recv.add(x)`, `recv.set(k, x)` or
// `recv[k] = x`, whose receiver is a name the scanned body binds or sees. Each operand is a
// literal (`args`) or an unshadowed name (`names`), else null in both. `at` is the write's node.
// `self[i]`: operand `i` is the variable of an enclosing `for` over the receiver itself, an element of
// the list written back into it.
// `arms`: a written `if` value's arm values, for a join whose arms are literals, names or element reads.
type TextWrite = { recv: string; op: "push" | "add" | "set" | "index"; args: (Expr | null)[]; names: (string | null)[]; self: boolean[]; arms: (Expr[] | null)[]; line: number; at: Expr };
const textWrites = new WeakMap<Stmt[], TextWrite[]>();
// The write nodes whose receiver an enclosing `if recv is T` of the same function body narrows: a
// write at `T`, which a scan of a body enclosing that `if` marks.
const narrowedWrites = new WeakSet<Expr>();

// The writes in `body` and everything nested in it, whether or not they run. A
// name a nested scope declares (a parameter, a loop variable, a nested block's binding) shadows
// the body's own for that scope. Receivers are bare names; a write through a field is not read.
function writesIn(body: Stmt[]): TextWrite[] {
  const hit = textWrites.get(body);
  if (hit) return hit;
  const out: TextWrite[] = [];
  const declsOf = (b: Stmt[]) => b.flatMap((x) => x.k === "let" ? [x.name] : x.k === "fn" ? [x.fn.name] : []);
  // The names an enclosing `if name is T` narrows here; a function body starts with none.
  let nw = new Set<string>();
  // Each enclosing `for v in name` loop's variable, mapped to the name it walks.
  let loopOf = new Map<string, string>();
  const scope = (b: Stmt[], sh: Set<string>, extra: string[]) => stmts(b, new Set([...sh, ...extra, ...declsOf(b)]));
  const fnBody = (f: FnDecl, sh: Set<string>) => {
    const ps = f.params.map((x) => x.name);
    const outer = nw;
    nw = new Set();
    if (Array.isArray(f.body)) scope(f.body, sh, ps);
    else expr(f.body, new Set([...sh, ...ps]));
    nw = outer;
  };
  const record = (at: Expr, recv: Expr, op: TextWrite["op"], xs: Expr[], line: number, sh: Set<string>) => {
    if (recv.k !== "id" || sh.has(recv.name)) return;
    const args = xs.map((x) => isNumLit(x) || x.k === "str" || x.k === "bool" ? x : null);
    const names = xs.map((x) => x.k === "id" && !sh.has(x.name) ? x.name : null);
    const self = xs.map((x) => x.k === "id" && loopOf.get(x.name) === recv.name);
    const armOf = (b: Stmt[] | null): Expr | null => { const l = b?.[b.length - 1]; return l?.k === "expr" ? l.e : null; };
    const arms = xs.map((x) => {
      if (x.k !== "if") return null;
      const vs = [armOf(x.t), armOf(x.f)];
      return vs.every((v) => v && (isNumLit(v) || v.k === "str" || v.k === "bool" || (v.k === "id" && !sh.has(v.name)) || (v.k === "index" && v.e.k === "id"))) ? vs as Expr[] : null;
    });
    if (nw.has(recv.name)) narrowedWrites.add(at);
    out.push({ recv: recv.name, op, args, names, self, arms, line, at });
  };
  function stmts(b: Stmt[], sh: Set<string>) {
    for (const x of b) {
      switch (x.k) {
        case "let": if (x.e) expr(x.e, sh); break;
        case "fn": fnBody(x.fn, sh); break;
        case "expr": expr(x.e, sh); break;
        case "return": if (x.e) expr(x.e, sh); break;
        case "while": expr(x.c, sh); scope(x.body, sh, []); break;
        case "forIn": {
          expr(x.e, sh);
          const outer = loopOf;
          if (x.e.k === "id" && !x.v2) loopOf = new Map([...loopOf, [x.v, x.e.name]]);
          scope(x.body, sh, x.v2 ? [x.v, x.v2] : [x.v]);
          loopOf = outer;
          break;
        }
        case "forRange":
          expr(x.a, sh); expr(x.b, sh); if (x.step) expr(x.step, sh);
          scope(x.body, sh, [x.v]);
          break;
        case "type": case "import": case "break": case "continue": break;
      }
    }
  }
  function expr(e: Expr, sh: Set<string>) {
    switch (e.k) {
      case "int": case "float": case "str": case "bool": case "null": case "id": case "val": return;
      case "interp": for (const p of e.parts) if (typeof p !== "string") expr(p, sh); return;
      case "list": for (const x of e.items) expr(x, sh); return;
      case "spread": expr(e.e, sh); return;
      case "obj": for (const f of e.fields) expr(f.e, sh); return;
      case "un": case "member": case "as": case "is": expr(e.e, sh); return;
      case "incdec": expr(e.target, sh); return;
      case "bin": expr(e.l, sh); expr(e.r, sh); return;
      case "index": expr(e.e, sh); expr(e.i, sh); return;
      case "assign":
        if (e.op === "=" && e.target.k === "index") record(e, e.target.e, "index", [e.target.i, e.e], e.line, sh);
        expr(e.target, sh); expr(e.e, sh);
        return;
      case "call":
        if (e.f.k === "member" && (e.f.name === "push" || e.f.name === "add")) {
          for (const a of e.args) if (a.e.k !== "spread") record(e, e.f.e, e.f.name, [a.e], e.line, sh);
        }
        if (e.f.k === "member" && e.f.name === "set" && e.args.length === 2) record(e, e.f.e, "set", e.args.map((a) => a.e), e.line, sh);
        expr(e.f, sh);
        for (const a of e.args) expr(a.e, sh);
        return;
      case "lambda": fnBody(e.fn, sh); return;
      case "if": {
        expr(e.c, sh);
        // A then-block under `name is T` writes through the narrowed name; a nested scope that
        // rebinds the name (`sh`) is not that name.
        const n = e.c.k === "is" && !e.c.neg && e.c.e.k === "id" ? e.c.e.name : null;
        const outer = nw;
        if (n !== null) nw = new Set([...nw, n]);
        scope(e.t, sh, []);
        nw = outer;
        if (e.f) scope(e.f, sh, []);
        return;
      }
      case "block": scope(e.body, sh, []); return;
      case "match":
        expr(e.e, sh);
        for (const a of e.arms) Array.isArray(a.body) ? scope(a.body, sh, []) : expr(a.body, sh);
        return;
    }
  }
  stmts(body, new Set());
  textWrites.set(body, out);
  return out;
}

// What a written value says about a list's element, for telling a text write's news apart.
export function writeSig(v: Val | KV): string {
  if (v instanceof KV) return writeSig(v.k) + "=>" + writeSig(v.v);
  if (v instanceof Lit) return v.i !== null ? "int" : "float";
  return numKind(v) ?? (v === null ? "null" : Array.isArray(v) ? "list" : typeof v === "object" ? v.constructor.name : typeof v);
}
type FnTy = Extract<Ty, { k: "fn" }>;
export class Fn { decl: FnDecl; env: Env; constructor(decl: FnDecl, env: Env) { this.decl = decl; this.env = env; } }
export class Bi { name: string; call: (args: Val[], ctx: Interp) => Val; constructor(name: string, call: (args: Val[], ctx: Interp) => Val) { this.name = name; this.call = call; } }
export const VOID = Symbol("void");
// A `std:io` stream (STD3.6): `stdin`, `stdout` and `stderr` are 0, 1 and 2.
export class StreamV { fd: number; constructor(fd: number) { this.fd = fd; } }
export type Val = number | bigint | Flt | Lit | boolean | string | null | Val[] | Rec | VMap | VSet | Fn | Bi | StreamV | typeof VOID;

class Ret { v: Val; constructor(v: Val) { this.v = v; } }
class Brk { label: string | null; v: Val | undefined; constructor(label: string | null, v: Val | undefined = undefined) { this.label = label; this.v = v; } }
// The value a `break v` left a loop with, by the loop's body (S6.4).
const brkVals = new WeakMap<Stmt[], Val>();
class Cont { label: string | null; constructor(label: string | null) { this.label = label; } }
// A bare `as` that failed: the enclosing function returns null (E8.2), or, for a cast selecting a
// member of a union, the operand itself, the remainder (E8.6).
class NullOut { v: Val; constructor(v: Val = null) { this.v = v; } }

// `tree`: an un-annotated `const`'s float constant tree, folded again at each read's use type (E9.1).
// `init`: an un-annotated binding's initializer, which `staticTy` reads its static type through.
// `arm`: the arm a record took where it was delivered into this union-typed binding, when that is
// its static type there or a union binding's it was handed on from.
// `unset`: a `let` with no initialiser not yet assigned, whose read traps; a
// module one is assigned only by a top-level statement (`modUnset`), not by a function it calls.
type Box = { v: Val; ty: Ty | null; mut: boolean; tree?: Expr; home?: Env; init?: Expr; arm?: string; unset?: boolean; modUnset?: boolean; neverNull?: boolean; intSpelled?: boolean };
type TyDef = { params: string[]; ty: Ty; nominal?: boolean; bound?: boolean };

// Whether a body holds a `return` with a value, outside the lambdas and functions it declares.
const valueReturns = new WeakMap<object, boolean>();
function returnsValue(body: Stmt[]): boolean {
  const memo = valueReturns.get(body);
  if (memo !== undefined) return memo;
  const walk = (x: unknown): boolean => {
    if (!x || typeof x !== "object") return false;
    if (Array.isArray(x)) return x.some(walk);
    const o = x as { k?: string; e?: unknown };
    if (o.k === "lambda" || o.k === "fn") return false;
    if (o.k === "return" && o.e) return true;
    return Object.values(o).some(walk);
  };
  const r = walk(body);
  valueReturns.set(body, r);
  return r;
}

// The storage operations each receiver kind carries (E11.4); `length` is a property, not here.
const BUILTIN_METHODS = {
  list: new Set(["push", "pop", "clear", "slice", "map", "filter", "get"]),
  map: new Set(["set", "get", "has", "delete", "keys", "values"]),
  set: new Set(["add", "has", "delete"]),
  string: new Set(["slice"]),
};
// The first byte offset of `needle` in `s` at or after `from`, or -1.
function byteIndexOf(s: string, needle: string, from: number): number {
  const b = bytes(s), n = bytes(needle);
  outer: for (let i = Math.max(from, 0); i + n.length <= b.length; i++) {
    for (let j = 0; j < n.length; j++) if (b[i + j] !== n[j]) continue outer;
    return i;
  }
  return -1;
}
function builtinMethod(o: Val, name: string): boolean {
  const k = Array.isArray(o) ? "list" : o instanceof VMap ? "map" : o instanceof VSet ? "set" : typeof o === "string" ? "string" : null;
  return k !== null && BUILTIN_METHODS[k].has(name);
}
// Whether `decl`'s `self` takes a receiver of `o`'s class (E11.4 step 3's O1 test): an un-annotated
// `self`, or one typed by a bare type parameter, takes every receiver.
function selfClassTakes(decl: FnDecl, o: Val): boolean {
  const p0 = decl.params[0];
  if (!p0 || p0.name !== "self") return false;
  if (!p0.ty) return true;
  const k = Array.isArray(o) ? "list" : o instanceof VMap ? "map" : o instanceof VSet ? "set" : typeof o === "string" ? "string" : null;
  const cls = (t: Ty): string[] => {
    switch (t.k) {
      case "list": return ["list"];
      case "map": return ["map"];
      case "union": return t.arms.flatMap(cls);
      case "lit": return typeof t.v === "string" ? ["string"] : [];
      case "name":
        if (t.args.length === 0 && decl.tparams.includes(t.name)) return ["any"];
        if (t.name === "string") return ["string"];
        if (isSetName(t.name)) return ["set"];
        return [];
      default: return [];
    }
  };
  const cs = cls(p0.ty);
  return cs.includes("any") || (k !== null && cs.includes(k));
}
// Whether a member, index or call chain holds a `?.` link.
function optBelow(e: Expr): boolean {
  for (let x: Expr = e;;) {
    if (x.k === "member") { if (x.opt) return true; x = x.e; }
    else if (x.k === "index") x = x.e;
    else if (x.k === "call") x = x.f;
    else return false;
  }
}
function pendingIn(env: Env | null, name: string): boolean {
  for (let e = env; e; e = e.parent) if (e.pending.has(name)) return true;
  return false;
}
// Whether the scope that declares `name` nearest declares it as a binding, not a function.
function nearerVar(env: Env | null, name: string): boolean {
  for (let e = env; e; e = e.parent) {
    if (e.vars.has(name)) return true;
    if (e.fns.has(name)) return false;
  }
  return false;
}

export class Env {
  vars = new Map<string, Box>();
  types = new Map<string, TyDef | "param">();
  fns = new Map<string, Fn[]>(); // overloads by first-parameter type (E11.4 O1)
  // A module's directory, as a file URL, which its relative imports resolve against.
  dir: string | null = null;
  lookupDir(): string {
    if (this.dir) return this.dir;
    if (this.parent) return this.parent.lookupDir();
    throw new Unsupported("relative import outside a multi-file case");
  }
  // The bindings this scope's body declares further down, not yet run: a read of one before its
  // declaration traps, except a literal `const`, which is its value wherever it stands.
  pending = new Map<string, LetStmt>();
  // Block-local functions whose declaration has not run yet.
  pendingFns = new Set<string>();
  // Places a matched deep `is` rebinds in this scope, by spelling (S1).
  places = new Map<string, Val>();
  lookupPlace(k: string): Val | undefined {
    return this.places.has(k) ? this.places.get(k) : this.parent?.lookupPlace(k);
  }
  parent: Env | null;
  constructor(parent: Env | null) { this.parent = parent; }
  // S3.1: a name this scope's body declares further down is that declaration's here too, so it
  // hides an outer one. A method call never names a binding, so it looks past one not yet run.
  lookup(n: string): Box | null {
    return this.vars.get(n) ?? (this.pending.has(n) ? null : this.parent?.lookup(n)) ?? null;
  }
  lookupFns(n: string, method = false): Fn[] | null {
    const own = this.pendingFns.has(n) ? undefined : this.fns.get(n);
    return own ?? (this.pending.has(n) && !method ? null : this.parent?.lookupFns(n, method)) ?? null;
  }
  lookupTy(n: string): TyDef | "param" | null {
    return this.types.get(n) ?? this.parent?.lookupTy(n) ?? null;
  }
}

const I32_MIN = -2147483648, I32_MAX = 2147483647;
const I64_MIN = -(1n << 63n), I64_MAX = (1n << 63n) - 1n;
// The sub-word storage types: their width and whether a read sign-extends (T1.3).
const SUBWORD: Record<string, [number, boolean, number, number]> = {
  u8: [8, false, 0, 255], i8: [8, true, -128, 127], u16: [16, false, 0, 65535], i16: [16, true, -32768, 32767],
};
// The low bits of `x` as a value of `SUBWORD` type `k` (E8.4).
const lowBits = (x: bigint, k: string): number =>
  Number(SUBWORD[k][1] ? BigInt.asIntN(SUBWORD[k][0], x) : BigInt.asUintN(SUBWORD[k][0], x));
const NUMERIC = new Set(["i32", "i64", "f64", "f32", "u8", "u16", "u32", "i8", "i16"]);
// Whether `o` is a list, string or map, which index natively whatever `"[]"` is declared.
function builtinIndexable(o: Val): boolean {
  return Array.isArray(o) || typeof o === "string" || o instanceof VMap;
}
// Whether a body with no declared result returns, on every `return` it has (at least one), the
// `null` literal: its result is the `null` type.
function returnsOnlyNull(body: Stmt[]): boolean {
  let seen = 0;
  const walk = (ss: Stmt[]): boolean => ss.every((x) => {
    if (x.k === "return") { seen++; return !!x.e && x.e.k === "null"; }
    if (x.k === "while" || x.k === "forIn" || x.k === "forRange") return walk(x.body);
    if (x.k === "expr" && x.e.k === "if") return walk(x.e.t) && (!x.e.f || walk(x.e.f));
    if (x.k === "expr" && x.e.k === "block") return walk(x.e.body);
    return true;
  });
  return walk(body) && seen > 0;
}

// The type names VL builds in: a type parameter spelled as one binds nothing.
const BUILTIN_TY = new Set([...NUMERIC, "boolean", "string", "void", "never", "any", "unknown"]);
const WIDENS: Record<string, string[]> = { i32: ["i64", "f64"], f32: ["f64"] };
const ANY: Ty = { k: "name", name: "any", args: [] };

// An f32 renders at its own width (lexical.md L7.3a): its exact decimal rounded
// half-even to the fewest digits whose f32 rounding is the value, then a neighbour where the
// rounded one falls in the narrower gap below a power of two. Independent of the hosts' test.
const f32dv = new DataView(new ArrayBuffer(8));
export function showF32(x: number): string {
  if (!Number.isFinite(x) || x === 0) return x === 0 ? "0" : String(x);
  const a = Math.abs(x);
  f32dv.setFloat64(0, a);
  const bits = f32dv.getBigUint64(0);
  const be = Number((bits >> 52n) & 2047n), frac = bits & ((1n << 52n) - 1n);
  const m = be === 0 ? frac : frac | (1n << 52n), e2 = (be === 0 ? 1 : be) - 1075;
  // a = D × 10^E exactly.
  const D = (e2 >= 0 ? m << BigInt(e2) : m * 5n ** BigInt(-e2)).toString(), E = Math.min(e2, 0);
  const at = (q: bigint, ex: number) => Number(`${q}e${ex}`);
  for (let p = 1; p <= 9; p++) {
    const ex = E + D.length - p;
    let q = BigInt(D.slice(0, p) || "0");
    const rest = D.slice(p), half = "5" + "0".repeat(Math.max(rest.length - 1, 0));
    if (rest.length && (rest > half || (rest === half && q % 2n === 1n))) q += 1n;
    const ok = [q, q - 1n, q + 1n].filter((c) => c > 0n && Math.fround(at(c, ex)) === a);
    if (ok.length) return (x < 0 ? "-" : "") + String(at(ok[0], ex));
  }
  return String(x);
}

export function show(v: Val): string {
  if (v === null) return "null";
  if (typeof v === "number") return String(v);
  if (typeof v === "bigint") return String(v);
  if (typeof v === "boolean") return String(v);
  if (typeof v === "string") return v;
  if (v instanceof Flt) return v.w === 32 ? showF32(v.v) : String(v.v);
  if (v instanceof Lit) return v.i !== null ? String(v.i) : String(v.f);
  if (Array.isArray(v)) return "[" + v.map(show).join(", ") + "]";
  if (v instanceof Rec) return "{" + [...v.f].map(([k, x]) => k + ": " + show(x)).join(", ") + "}";
  if (v instanceof VMap) return "Map{" + [...v.m.values()].map(([k, x]) => show(k) + ": " + show(x)).join(", ") + "}";
  if (v instanceof VSet) return "Set{" + [...v.m.values()].map(show).join(", ") + "}";
  if (v === VOID) return "void";
  return "<function>";
}
function showTy(t: Ty): string {
  switch (t.k) {
    case "name": return t.name + (t.args.length ? "<" + t.args.map(showTy).join(", ") + ">" : "");
    case "list": return showTy(t.el) + "[]";
    case "map": return "{[" + showTy(t.key) + "]: " + showTy(t.val) + "}";
    case "union": return t.arms.map(showTy).join(" | ");
    case "rec": return "{" + t.fields.map((f) => f.name + (f.opt ? "?" : "") + ": " + showTy(f.ty)).join(", ") + "}";
    case "fn": return "(" + t.params.map(showTy).join(", ") + ") => " + showTy(t.ret);
    case "lit": return typeof t.v === "string" ? JSON.stringify(t.v) : String(t.v);
    case "null": return "null";
    case "inter": return t.arms.map(showTy).join(" & ");
    case "not": return "!" + showTy(t.t);
    case "typeof": return "typeof " + t.path.join(".");
  }
}

// ── numbers ────────────────────────────────────────────────────────────────────────

function numKind(v: Val): string | null {
  if (typeof v === "number") return "i32";
  if (typeof v === "bigint") return "i64";
  if (v instanceof Flt) return v.w === 64 ? "f64" : "f32";
  return null;
}
function wrap32(x: bigint): number { return Number(BigInt.asIntN(32, x)); }
function wrap64(x: bigint): bigint { return BigInt.asIntN(64, x); }

// A constant at the numeric type `k` (T2.1-T2.4, E9.1). Out of range is a checker refusal
// the program should never have passed, so it is a TypeFault.
// Ruling 4.1: an integer constant at a float the float cannot hold exactly is refused.
function intAtFloat(x: bigint, n: number, k: string): number {
  if (!Number.isFinite(n) || BigInt(n) !== x) throw new LitFault(`literal typed from uses: constant ${x} is not exact at ${k}`);
  return n;
}
// E9.1: a finite constant past f32's largest finite value is refused; an infinity stays one.
function f32Finite(f: number, r: number): number {
  if (Number.isFinite(f) && !Number.isFinite(r)) throw new LitFault(`literal typed from uses: constant ${f} overflows f32`);
  return r;
}
// `cast` marks an `as` conversion; anywhere else a float constant stays a float.
function litTo(l: Lit, k: string, cast = false): Val {
  if (l.i !== null) {
    const x = l.i;
    switch (k) {
      case "i32":
        // T2.3/E9.1: a radix tree is a bit pattern at the use's width; a ring operator commutes
        // with wrapping, so wrapping the exact value is the same as computing at the width.
        // T2.3: a pattern wider than 32 bits is i64, which an i32 does not hold.
        if (l.radix === 64) throw new LitFault(`literal typed from uses: a pattern wider than 32 bits at i32`);
        if (l.longShift) throw new LitFault(`literal typed from uses: a shift by 32 or more at i32`);
        if (l.radix) return wrap32(x);
        if (l.join && l.derived) return wrap32(x);
        if (x < BigInt(I32_MIN) || x > BigInt(I32_MAX)) throw new LitFault(`literal typed from uses: constant ${x} overflows i32`);
        return Number(x);
      case "i64":
        if (l.radix || widthDep(l)) return wrap64(v64(l));
        // A tree over a literal join is no constant (E9.1 does not list `if`): it wraps.
        if (l.join) return wrap64(x);
        if (x < I64_MIN || x > I64_MAX) throw new LitFault(`literal typed from uses: constant ${x} overflows i64`);
        return x;
      case "f64":
        if (l.radix && l.lone) return radixFloat(x, 64, false);
        // T2.3: a radix tree computes exactly, and the float must hold its value exactly.
        if (l.radix) { const v = radixValue(l); return new Flt(intAtFloat(v, Number(v), "f64"), 64); }
        return new Flt(intAtFloat(x, Number(x), "f64"), 64);
      case "f32":
        if (l.radix && l.lone) return radixFloat(x, 32, false);
        if (l.radix) { const v = radixValue(l); return new Flt(intAtFloat(v, bigToF32(v), "f32"), 32); }
        return new Flt(intAtFloat(x, Math.fround(Number(x)), "f32"), 32);
      case "u8": case "u16": case "u32": case "i8": case "i16": return litTo(l, "i32", cast);
    }
  } else {
    const f = l.f!;
    switch (k) {
      case "f64": return new Flt(f, 64);
      case "f32": return new Flt(f32Finite(f, l.q && l.q[0] !== 0n ? ratToF32(l.q[0], l.q[1]) : Math.fround(f)), 32);
      // T2.5: a float constant is a float wherever it goes, so outside a cast it
      // adopts no integer type (the checker refuses it at an integer slot; a comparison meets at the
      // float).
      case "i32": case "i64":
        if (!cast) return new Flt(f, 64);
        if (!Number.isInteger(f)) throw new LitFault(`literal typed from uses: constant ${f} is not a whole number`);
        return litTo(new Lit(BigInt(f), null, false), k);
    }
  }
  throw new TypeFault(`constant at ${k}`);
}
// T2.3: a radix tree in a value context is computed exactly, as a decimal tree is; a tree whose
// 64-bit reading a width-dependent operator set keeps that reading.
function radixValue(l: Lit): bigint {
  if (l.ex !== null) return l.ex;
  return widthDep(l) && !l.countRadix ? wrap64(v64(l)) : l.i!;
}

// T2.3: the radix constant `l` read beside several number types, or none, as the decimal of its value.
// With `hasI64` a leaf wider than 32 bits, or one negated, is the `i64` with its bits.
function radixDecimal(l: Lit, hasI64 = true): Lit {
  const x = hasI64 && isWideLeaf(l) ? wrap64(l.i!) : radixValue(l);
  const d = new Lit(x, null, 0);
  d.wideDec = x < BigInt(I32_MIN) || x > BigInt(I32_MAX);
  return d;
}

// Whether `l` is a radix literal of more than 32 bits, or one negated.
function isWideLeaf(l: Lit): boolean {
  return (l.lone || l.negLone) && l.radix === 64;
}

// T2.3 (owner ruling 4.1): a radix literal in a float context is the value its digits spell.
// At a destination or a peer the float must hold it exactly, as a decimal literal must;
// only `as f32` / `as f64` rounds. The bit-pattern reading is for integer contexts only.
function radixFloat(u: bigint, w: 32 | 64, round: boolean): Flt {
  const v = w === 32 ? Math.fround(Number(u)) : Number(u);
  if (!round && BigInt(v) !== u) throw new TypeFault(`constant ${u} is not exact at f${w}`);
  return new Flt(v, w);
}
function litDefault(l: Lit): Val {
  if (l.f !== null) return new Flt(l.f, 64);
  const x = l.i!;
  // T2.3: a pattern of 32 bits or fewer is the i32 with those bits; a wider one is i64.
  // T2.3: a tree of patterns of 32 bits or fewer is the i32 with those bits; a wider one is i64.
  if (l.radix) return l.radix === 64 || l.wideDec ? wrap64(v64(l)) : wrap32(x);
  if (l.longShift) return litTo(l, "i64");
  // A tree over a literal join is typed by its arms, not its value, and wraps there.
  if (l.join && l.derived) return l.wideDec ? wrap64(x) : wrap32(x);
  if (x >= BigInt(I32_MIN) && x <= BigInt(I32_MAX)) return Number(x);
  return litTo(l, "i64");
}
function toKind(v: Val, k: string): Val {
  if (v instanceof Lit) return litTo(v, k);
  const vk = numKind(v);
  if (vk === k) return v;
  if (vk === "i32" && k === "i64") return BigInt(v as number);
  if (vk === "i32" && k === "f64") return new Flt(v as number, 64);
  if (vk === "f32" && k === "f64") return new Flt((v as Flt).v, 64);
  throw new TypeFault(`${vk} ${show(v)} meets ${k} (no implicit conversion, T2.6)`);
}
function wider(a: string, b: string): string {
  if (a === b) return a;
  const s = new Set([a, b]);
  if (s.has("i32") && s.has("i64")) return "i64";
  if (s.has("i32") && s.has("f64")) return "f64";
  if (s.has("f32") && s.has("f64")) return "f64";
  throw new TypeFault(`operator mixes ${a} and ${b} (E2.2)`);
}

// The double nearest n/d (d > 0), ties to even: one rounding, as E9.1 asks.
export function ratToDouble(n: bigint, d: bigint): number {
  if (n === 0n) return 0;
  const neg = n < 0n;
  if (neg) n = -n;
  const bl = (x: bigint) => x.toString(2).length;
  let e = bl(n) - bl(d) - 54;
  let q: bigint, rem: boolean;
  if (e >= 0) { const dd = d << BigInt(e); q = n / dd; rem = n % dd !== 0n; }
  else { const nn = n << BigInt(-e); q = nn / d; rem = nn % d !== 0n; }
  while (q >= (1n << 54n)) { rem = rem || (q & 1n) === 1n; q >>= 1n; e++; }
  const guard = q & 1n;
  q >>= 1n;
  e++;
  if (guard === 1n && (rem || (q & 1n) === 1n)) { q += 1n; if (q === (1n << 53n)) { q >>= 1n; e++; } }
  if (e > 971 || e < -1074) return (neg ? -1 : 1) * (Number(n) / Number(d));
  const v = Number(q) * Math.pow(2, e);
  return neg ? -v : v;
}

// The f32 nearest n/d (d > 0), ties to even, rounded once from the exact value (E9.1); a
// subnormal or out-of-range result goes through the double, where one rounding is not at stake.
export function ratToF32(n: bigint, d: bigint): number {
  if (n === 0n) return 0;
  const neg = n < 0n;
  if (neg) n = -n;
  const bl = (x: bigint) => x.toString(2).length;
  let e = bl(n) - bl(d) - 26;
  let q: bigint, rem: boolean;
  if (e >= 0) { const dd = d << BigInt(e); q = n / dd; rem = n % dd !== 0n; }
  else { const nn = n << BigInt(-e); q = nn / d; rem = nn % d !== 0n; }
  while (q >= (1n << 25n)) { rem = rem || (q & 1n) === 1n; q >>= 1n; e++; }
  const guard = q & 1n;
  q >>= 1n;
  e++;
  if (guard === 1n && (rem || (q & 1n) === 1n)) { q += 1n; if (q === (1n << 24n)) { q >>= 1n; e++; } }
  if (e > 104 || e < -149) return Math.fround(ratToDouble(neg ? -n : n, d));
  const v = Number(q) * Math.pow(2, e);
  return neg ? -v : v;
}

// A constant's default type beside another constant: a radix pattern of 32 bits beside a decimal
// whose default is i64 is read at i64, its peer's width (T2.3).
function pairDefault(l: Lit, other: Lit): Val {
  const d = litDefault(l);
  // T2.3: a pattern beside a constant whose default is i64, radix or decimal, is zero-extended.
  if (l.radix === 32 && !l.wideDec && other.i !== null && numKind(litDefault(other)) === "i64") return litTo(l, "i64");
  // a constant whose value depends on its width (`(-1) >>> 30`) takes that i64 too
  if (widthDep(l) && other.i !== null && numKind(litDefault(other)) === "i64") return litTo(l, "i64");
  return d;
}

function asJoin(l: Lit): Lit {
  const j = new Lit(l.i, l.f, l.radix, l.q);
  j.wideDec = l.wideDec;
  j.longShift = l.longShift;
  j.w64 = l.w64;
  j.trap64 = l.trap64;
  j.ex = l.ex;
  // the arm's own literal, so a use reads it as it reads that literal (T2.3)
  j.lone = l.lone;
  j.negLone = l.negLone;
  j.join = true;
  return j;
}

// A shift of a constant by a run-time count: no constant, but typed as one toward its use (Q8).
function constShift(e: Expr): boolean {
  return e.k === "bin" && ["<<", ">>", ">>>"].includes(e.op) && constLike(e.l) && !isConstTree(e.r);
}

// A constant-left shift, or `-`/`~` over one: typed as a constant toward its use (Q8, 4.2).
function shiftTree(e: Expr): boolean {
  return constShift(e) || (e.k === "un" && (e.op === "-" || e.op === "~") && shiftTree(e.e));
}

// A tree whose leaves are constants, constant-left shifts and literal joins of such trees: no
// constant (a join is not, E9.1), but typed as one toward its use (4.3, Q8, T2.4).
function constLike(e: Expr): boolean {
  if (isConstTree(e) || shiftTree(e)) return true;
  if (e.k === "un") return (e.op === "-" || e.op === "~") && constLike(e.e);
  if (e.k === "bin") return ["+", "-", "*", "~/", "%", "&", "|", "^", "<<", ">>", ">>>"].includes(e.op) && constLike(e.l) && (constLike(e.r) || ["<<", ">>", ">>>"].includes(e.op));
  if (e.k === "if") {
    const tail = (b: Stmt[] | null) => { const t = b && b.length ? b[b.length - 1] : null; return !!t && t.k === "expr" && constLike(t.e); };
    return tail(e.t) && tail(e.f);
  }
  return false;
}

// A float tree that is no constant only because it holds a join of float constants
// (`0.1 % (if c { 3.0 } else { 0.5 })`): typed toward its use as a constant is (4.3).
function floatJoinTree(e: Expr): boolean {
  const leaf = (x: Expr): boolean => {
    if (isConstTree(x)) return treeHas(x, "float");
    if (x.k === "un") return x.op === "-" && leaf(x.e);
    if (x.k === "bin") return ["+", "-", "*", "/", "~/", "%"].includes(x.op) && (leaf(x.l) || isConstTree(x.l)) && (leaf(x.r) || isConstTree(x.r)) && (leaf(x.l) || leaf(x.r));
    if (x.k === "if") {
      const tail = (b: Stmt[] | null) => { const t = b && b.length ? b[b.length - 1] : null; return !!t && t.k === "expr" && leaf(t.e); };
      return tail(x.t) && tail(x.f);
    }
    return false;
  };
  return !isConstTree(e) && leaf(e);
}

// The types that an operator hands to its operands. A constant is computed at such a type (E9.1), but where
// values with a type meet in an operand, nothing asks for a type (T3.6).
const operandTys = new WeakSet<object>();
function asOperandTy(t: Ty | null): Ty | null {
  if (!t || operandTys.has(t)) return t;
  const c = { ...t };
  operandTys.add(c);
  return c;
}
// The type asked for of the join `e`, whose own place asks for `exp`.
function joinExp(e: Expr, exp: Ty | null): Ty | null {
  const constant = (x: Expr | Stmt[] | null): boolean => {
    if (x === null) return false;
    if (Array.isArray(x)) { const t = x[x.length - 1]; return !!t && (t.k === "return" || t.k === "break" || t.k === "continue" || (t.k === "expr" && constant(t.e))); }
    return x.k === "if" ? constant(x.t) && constant(x.f) : x.k === "match" ? x.arms.every((a) => constant(a.body)) : constLike(x);
  };
  return exp && operandTys.has(exp) && !constant(e) ? null : exp;
}

function isConstTree(e: Expr, env?: Env): boolean {
  if (isNumLit(e)) return true;
  // A name whose only declaration is a `const` of a constant tree is that constant (T2.4, Q8); a
  // block-local one is, once declared, when `env` is given.
  if (e.k === "id") return constNames.has(e.name) || !!env?.lookup(e.name)?.tree;
  if (e.k === "un") return (e.op === "-" || e.op === "~") && isConstTree(e.e, env);
  return e.k === "bin" && ["+", "-", "*", "/", "~/", "%", "&", "|", "^", "<<", ">>", ">>>"].includes(e.op) && isConstTree(e.l, env) && isConstTree(e.r, env);
}

// A constant tree that may also hold an `if` whose arms are constant trees: a literal join, whose
// value is a literal whatever its condition, so the tree folds at the width it is used at
// (T3.6, T2.5; an f64 meeting an `f32` operand) (4.3, Q9).
function isJoinTree(e: Expr): boolean {
  if (isConstTree(e)) return true;
  if (e.k === "if") {
    if (!pure(e.c)) return false;
    const tail = (b: Stmt[] | null) => !!b && b.length === 1 && b[0].k === "expr" && isJoinTree(b[0].e);
    return tail(e.t) && tail(e.f);
  }
  if (e.k === "un") return (e.op === "-" || e.op === "~") && isJoinTree(e.e);
  return e.k === "bin" && ["+", "-", "*", "/", "~/", "%", "&", "|", "^", "<<", ">>", ">>>"].includes(e.op) && isJoinTree(e.l) && isJoinTree(e.r);
}

// E9.1: a literal tree over `if` and `match` joins has one value per path: the tree with each join
// replaced by that path's arm. Pushing the tree into a join's tails gives each path that tree,
// with the conditions run once. Only where each join's tails are literal trees of one kind
// (decimal, radix, float), so the arms' meet (T3.6, T2.3) changes no tail; null otherwise.
const perPathMemo = new WeakMap<object, Expr | null>();
function perPathJoin(e: Expr): Expr | null {
  if (perPathMemo.has(e)) return perPathMemo.get(e)!;
  const OPS = ["+", "-", "*", "/", "~/", "%", "&", "|", "^", "<<", ">>", ">>>"];
  const litTree = (x: Expr): boolean => isNumLit(x) || (x.k === "un" && (x.op === "-" || x.op === "~") && litTree(x.e)) ||
    (x.k === "bin" && OPS.includes(x.op) && litTree(x.l) && litTree(x.r));
  const kind = (x: Expr) => (treeHas(x, "float") ? 1 : 0) | (treeHas(x, "radix") ? 2 : 0);
  const tailOf = (b: Stmt[] | Expr | null): Expr | null => {
    if (b === null) return null;
    if (!Array.isArray(b)) return b;
    const t = b.length ? b[b.length - 1] : null;
    return t && t.k === "expr" ? t.e : null;
  };
  // the join's value tails, through nested joins; null when one is no literal tree
  const tails = (j: Expr, out: Expr[]): boolean => {
    const arms: (Stmt[] | Expr | null)[] = j.k === "if" ? [j.t, j.f] : j.k === "match" ? j.arms.map((a) => a.body) : [];
    for (const a of arms) {
      const t = tailOf(a);
      if (t === null) return false;
      if (t.k === "if" || t.k === "match") { if (!tails(t, out)) return false; } else if (litTree(t)) out.push(t); else return false;
    }
    return true;
  };
  const joins: Expr[] = [];
  const shape = (x: Expr): boolean => {
    if (x.k === "if" || x.k === "match") { joins.push(x); return x.k === "match" || x.f !== null; }
    if (isNumLit(x)) return true;
    if (x.k === "un") return (x.op === "-" || x.op === "~") && shape(x.e);
    return x.k === "bin" && OPS.includes(x.op) && shape(x.l) && shape(x.r);
  };
  let r: Expr | null = null;
  const oneKind = (jn: Expr): boolean => {
    const ls: Expr[] = [];
    return tails(jn, ls) && ls.length > 0 && ls.every((l) => kind(l) === kind(ls[0]));
  };
  // a tail tree that holds another join is read per path again when it is evaluated
  if ((e.k === "bin" || e.k === "un") && shape(e) && joins.length >= 1 && joins.every(oneKind)) {
    const j = joins[0];
    const put = (x: Expr, by: Expr): Expr =>
      x === j ? by : x.k === "un" ? { ...x, e: put(x.e, by) } : x.k === "bin" ? { ...x, l: put(x.l, by), r: put(x.r, by) } : x;
    const into = (jn: Expr): Expr => {
      const tail = (b: Stmt[] | Expr | null): Stmt[] | Expr | null => {
        const t = tailOf(b);
        if (b === null || t === null) return b;
        const nt = t.k === "if" || t.k === "match" ? into(t) : put(e, t);
        if (nt !== t && (t.k === "if" || t.k === "match")) nestedJoins.add(nt);
        if (!Array.isArray(b)) return nt;
        const last = b[b.length - 1];
        return [...b.slice(0, -1), { ...last, e: nt } as Stmt];
      };
      if (jn.k === "if") return { ...jn, t: tail(jn.t) as Stmt[], f: tail(jn.f) as Stmt[] | null };
      if (jn.k === "match") return { ...jn, arms: jn.arms.map((a) => ({ ...a, body: tail(a.body) as Expr | Stmt[] })) };
      return jn;
    };
    r = into(j);
  }
  perPathMemo.set(e, r);
  return r;
}

// Whether evaluating `e` again can change nothing: no call, assignment or step.
function pure(e: Expr): boolean {
  switch (e.k) {
    case "int": case "float": case "bool": case "null": case "id": case "str": return true;
    case "un": return pure(e.e);
    case "bin": return pure(e.l) && pure(e.r);
    default: return false;
  }
}

function negatedRadix(e: Expr): boolean {
  if (e.k === "id") { const d = constInits.get(e.name); return !!d && negatedRadix(d); }
  if (e.k === "un" && e.op === "-") return negatedRadix(e.e);
  return e.k === "int" && !!e.radix;
}

// Whether an arithmetic tree, constant or not, has a radix literal among its operands.
function radixShaped(e: Expr): boolean {
  if (e.k === "int") return !!e.radix;
  if (e.k === "un") return (e.op === "-" || e.op === "~") && radixShaped(e.e);
  return e.k === "bin" && ["+", "-", "*", "/", "~/", "%", "&", "|", "^", "<<", ">>", ">>>"].includes(e.op) &&
    (radixShaped(e.l) || radixShaped(e.r));
}

// Whether a constant tree holds a radix literal, or a float literal.
// A name reads the tree of the `const` it names: a local one's from `env`, else a module one's.
// Whether a join tree has a radix leaf in any arm.
function joinHasRadix(e: Expr): boolean {
  if (e.k === "if") {
    const arm = (b: Stmt[] | null) => !!b && b.length === 1 && b[0].k === "expr" && joinHasRadix(b[0].e);
    return arm(e.t) || arm(e.f);
  }
  if (e.k === "un") return joinHasRadix(e.e);
  if (e.k === "bin") return joinHasRadix(e.l) || (!SHIFTS.has(e.op) && joinHasRadix(e.r));
  return treeHas(e, "radix");
}
const SHIFTS = new Set(["<<", ">>", ">>>"]);
// T2.3: read as a value, a radix leaf outside a shift's count makes the tree 64 bits wide.
function valueHasRadix(e: Expr): boolean {
  if (e.k === "id") { const d = constInits.get(e.name); return !!d && valueHasRadix(d); }
  if (e.k === "un") return valueHasRadix(e.e);
  if (e.k === "bin") return valueHasRadix(e.l) || (!SHIFTS.has(e.op) && valueHasRadix(e.r));
  return treeHas(e, "radix");
}
function treeHas(e: Expr, what: "radix" | "float", env?: Env): boolean {
  if (e.k === "int") return what === "radix" && !!e.radix;
  if (e.k === "float") return what === "float";
  if (e.k === "id") { const d = env?.lookup(e.name)?.tree ?? constInits.get(e.name); return !!d && treeHas(d, what, env); }
  if (e.k === "un") return treeHas(e.e, what, env);
  return e.k === "bin" && (treeHas(e.l, what, env) || treeHas(e.r, what, env));
}
const F64_TY: Ty = { k: "name", name: "f64", args: [] };
const I64_TY: Ty = { k: "name", name: "i64", args: [] };
const I32_TY: Ty = { k: "name", name: "i32", args: [] };

function litHolds(l: Lit, k: string): boolean {
  if (l.i === null) return k === "f64" || k === "f32";
  if (l.radix) return k !== "i32" || (l.radix === 32 && !l.wideDec);
  if (l.longShift && k === "i32") return false;
  if (k === "i32") return l.i >= BigInt(I32_MIN) && l.i <= BigInt(I32_MAX);
  if (k === "i64") return l.i >= I64_MIN && l.i <= I64_MAX;
  return true;
}

// Owner ruling 4.3 (T3.6): a literal joined with a typed numeric value adopts that type when it
// fits: an integer literal when the type holds it exactly, a float literal at f32 or f64.
// T3.6 with T2.1: beside a typed integer the join takes that integer, so an integer literal no
// 64-bit integer holds is refused there, as it is bound to a const first.
function refuseWideBesideInt(l: Lit, k: string | null): void {
  if (!k || !NUMERIC.has(k) || k === "f64" || k === "f32" || l.i === null || l.radix) return;
  if (l.i < I64_MIN || l.i > I64_MAX) throw new LitFault(`literal typed from uses: constant ${l.i} overflows i64`);
}
function joinFits(l: Lit, k: string): boolean {
  if (!litHolds(l, k)) return false;
  if (l.i === null || l.radix || (k !== "f32" && k !== "f64")) return true;
  const n = k === "f32" ? Math.fround(Number(l.i)) : Number(l.i);
  return Number.isFinite(n) && BigInt(n) === l.i;
}

export function parseRat(s: string): [bigint, bigint] {
  const m = /^([0-9]*)(?:\.([0-9]*))?(?:[eE]([-+]?[0-9]+))?$/.exec(s)!;
  const frac = m[2] ?? "", exp = Number(m[3] ?? "0") - frac.length;
  const digits = BigInt((m[1] || "0") + frac);
  return exp >= 0 ? [digits * 10n ** BigInt(exp), 1n] : [digits, 10n ** BigInt(-exp)];
}

// True while the constant tree initialising a binding annotated `f32` is evaluated (E9.1).
let f32Fold = false
// True while a cast's operand is evaluated, which E8.1 reads at the cast's width.
let castOperand = false

// E9.1 / ruling 4.2: a radix constant is a bit pattern at its use's width under every operator.
// The width is 64 at an i64 or f64 use, 32 at an i32 one, and with no use the tree's default
// (T2.3). Ring operators commute with wrapping, so only these need the width before they run.
function radixWidth(op: string, a: Lit, b: Lit, expK: string | null): 32 | 64 {
  if (expK === "i64" || expK === "f64" || expK === "f32") return 64;
  // Q8: a constant shift count of 32 to 63 makes the untyped left operand i64, beside a peer
  // too (an i32 destination refuses it at check, E6.2).
  if (["<<", ">>", ">>>"].includes(op) && b.i !== null && b.i >= 32n && b.i <= 63n) return 64;
  if (expK) return 32;
  return a.radix === 64 || b.radix === 64 || a.wideDec || b.wideDec ? 64 : 32;
}
function radixAtWidth(op: string, a: Lit, b: Lit, expK: string | null): Lit {
  const w = radixWidth(op, a, b, expK);
  const at = (w: 32 | 64, p: bigint, q: bigint): bigint => {
    const W = BigInt(w), x = BigInt.asIntN(w, p), y = BigInt.asIntN(w, q), n = y & (W - 1n);
    if ((op === "~/" || op === "%") && y === 0n) throw new Trap("integer divide by zero");
    if (op === "~/" && y === -1n && x === -(1n << (W - 1n))) throw new Trap("integer overflow");
    const r = op === "~/" ? x / y : op === "%" ? x % y : op === "&" ? x & y : op === "|" ? x | y : op === "^" ? x ^ y
      : op === "<<" ? x << n : op === ">>" ? x >> n : BigInt.asUintN(w, x) >> n;
    return BigInt.asIntN(w, r);
  };
  // A shift count is typed by itself, never by the left operand (Q8): it keeps its own reading.
  const shift = op === "<<" || op === ">>" || op === ">>>";
  const cnt = (): bigint => b.radix === 64 || b.wideDec ? v64(b) : b.i!;
  const q64 = (): bigint => shift ? cnt() : v64(b);
  // T2.3: a leaf wider than 32 bits is i64, so an i32 use cannot hold the tree.
  if (expK === "i32" && (a.radix === 64 || (!shift && b.radix === 64))) throw new LitFault("literal typed from uses: a pattern wider than 32 bits at i32");
  const l = new Lit(w === 64 ? at(64, v64(a), q64()) : at(32, a.i!, b.i!), null, w);
  l.derived = true;
  l.countRadix = shift && (!a.radix || a.countRadix);
  // No use has fixed the width: keep the 64-bit reading for a use that turns out to be i64.
  if (w === 32 && !expK) {
    try {
      const r = at(64, v64(a), q64());
      if (r !== l.i) l.w64 = r;
    } catch (x) {
      if (!(x instanceof Trap)) throw x;
      l.trap64 = true;
    }
  }
  const e = exactOp(op, exactOf(a), exactOf(b));
  if (e !== null && e !== l.i) l.ex = e;
  return l;
}

// The exact value of radix operator `op` over exact operands, or null where it has none.
function exactOp(op: string, x: bigint, y: bigint): bigint | null {
  if ((op === "~/" || op === "%") && y === 0n) return null;
  if ((op === "<<" || op === ">>" || op === ">>>") && (y < 0n || y > 1024n)) return null;
  switch (op) {
    case "~/": return x / y;
    case "%": return x % y;
    case "&": return x & y;
    case "|": return x | y;
    case "^": return x ^ y;
    case "<<": return x << y;
    case ">>": return x >> y;
    case ">>>": return x >= 0n ? x >> y : null;
  }
  return null;
}
function exactOf(l: Lit): bigint { return l.ex ?? l.i!; }

// E2.3: `/` takes a float on at least one side.
const DIVIDES_FLOATS = "`/` between two integers";

function litArith(op: string, a: Lit, b: Lit, expK: string | null = null): Val {
  // T2.3: a radix literal that is only a shift's count counts as the decimal of its value.
  if ((op === "<<" || op === ">>") && !a.radix && b.lone) b = radixDecimal(b);
  // a radix literal meeting a float constant is the value its digits spell (T2.3); a radix tree
  // beside that f64 computes at 64 bits (ruling 4.2)
  const atFloat = (x: Lit) => x.lone ? radixFloat(x.i!, 64, false) : new Flt(Number(wrap64(v64(x))), 64);
  if ((a.f !== null && b.radix) || (b.f !== null && a.radix)) return arith(op, a.radix ? atFloat(a) : a, b.radix ? atFloat(b) : b);
  if (a.i !== null && b.i !== null) {
    const x = a.i, y = b.i, radix = Math.max(Number(a.radix), Number(b.radix));
    const shift = SHIFTS.has(op), long = a.longShift || (shift ? y >= 32n && y <= 63n : b.longShift);
    // T2.3: the divisor is read at the calculation's size, where it may be zero or not.
    const zero = (radix && radixWidth(op, a, b, expK) === 64 ? wrap64(v64(b)) : y) === 0n;
    const L = (r: bigint) => { const l = new Lit(r, null, radix); l.longShift = long; l.wideDec = a.wideDec || b.wideDec || long; return l; };
    // An operand's 64-bit reading is carried through.
    const ring = (f: (p: bigint, q: bigint) => bigint): Lit => {
      const l = L(f(x, y));
      if (a.ex !== null || b.ex !== null) { const e = f(exactOf(a), exactOf(b)); if (e !== l.i) l.ex = e; }
      if (widthDep(a) || widthDep(b)) {
        try { const r = f(v64(a), v64(b)); if (r !== l.i) l.w64 = r; } catch (t) { if (!(t instanceof Trap)) throw t; l.trap64 = true; }
      }
      return l;
    };
    switch (op) {
      case "+": return ring((p, q) => p + q);
      case "-": return ring((p, q) => p - q);
      case "*": return ring((p, q) => p * q);
      // the checker refuses a decimal tree's zero divisor; what reaches here runs, and traps (T1.2);
      // a radix tree's divisor is read at its width, which may make it zero (ruling A)
      // D2.3: a constant integer division by zero has no value, so it is refused, radix or not.
      case "/": throw new TypeFault(DIVIDES_FLOATS);
      case "~/": if (zero) throw new TypeFault("division by zero in a constant expression"); if (radix) return radixAtWidth(op, a, b, expK); return ring((p, q) => p / q);
      case "%": if (zero) throw new TypeFault("division by zero in a constant expression"); if (radix) return radixAtWidth(op, a, b, expK); return ring((p, q) => p % q);
      case "&": case "|": case "^": case "<<": case ">>": case ">>>":
        if (radix) return radixAtWidth(op, a, b, expK);
        if (op === "&") return ring((p, q) => p & q);
        if (op === "|") return ring((p, q) => p | q);
        if (op === "^") return ring((p, q) => p ^ q);
        if (op === "<<") return ring((p, q) => p << q);
        if (op === ">>") return ring((p, q) => p >> q);
        // `>>>` of a non-negative constant is `>>`; of a negative one it needs a width: i64 at an
        // i64 use or under Q8's count of 32 to 63, else the default.
        if (x >= 0n) return L(x >> y);
        if (expK === "i64" || (y >= 32n && y <= 63n)) return arith(">>>", litTo(a, "i64"), litDefault(b));
        if (expK || a.wideDec || y < 0n || y > 31n) return arith(">>>", litDefault(a), litDefault(b));
        // No use has fixed the width: the 32-bit reading, with the 64-bit one for an i64 use.
        { const l = L(BigInt.asIntN(32, BigInt.asUintN(32, x) >> y)), r = BigInt.asUintN(64, x) >> y; if (r !== l.i) l.w64 = r; return l; }
    }
  } else {
    // E9.1: a float constant folds in IEEE, as at run time; an integer
    // operand converts to the nearest double first. JS numbers are IEEE doubles, `%` is `fmod`.
    // A tree used at `f32` folds in f32 arithmetic instead (`expK`, or `f32Fold` at a binding).
    const f32 = f32Fold || expK === "f32";
    const at = f32 ? (v: number) => f32Finite(v, Math.fround(v)) : (v: number) => v;
    // At f32 a written leaf rounds once from its exact value, not again from its double.
    const leaf = (l: Lit) => f32 && l.q ? f32Finite(l.f ?? Number(l.i), ratToF32(l.q[0], l.q[1])) : at(l.f ?? Number(l.i));
    const x = leaf(a), y = leaf(b);
    switch (op) {
      case "+": return new Lit(null, at(x + y), false);
      case "-": return new Lit(null, at(x - y), false);
      case "*": return new Lit(null, at(x * y), false);
      case "/": return new Lit(null, at(x / y), false);
      case "%": return new Lit(null, at(x % y), false);
    }
  }
  throw new TypeFault(`operator ${op} on constants`);
}

// `expK` is the numeric destination, when there is one. A constant that does not fit its typed
// peer computes at a wider destination instead, the peer widened (E9.1: an i64
// binding, return, argument or operator peer adopts the literal tree).
function arith(op: string, a: Val, b: Val, expK: string | null = null): Val {
  // A typed count never types the operand (Q8): an `i64` count shifts an `i32` value by
  // the count modulo 32, as the wasm shift takes it.
  if (["<<", ">>", ">>>"].includes(op) && typeof a === "number" && typeof b === "bigint") b = Number(BigInt.asUintN(5, b));
  if (a instanceof Lit && b instanceof Lit && (a.join || b.join)) {
    // A literal join beside a constant, with no use yet, stays an untyped join: the tree is typed
    // where it is used, as a constant tree is (4.3, one rule for every join form).
    // Only a ring operator commutes with wrapping, so only it may run before the join is typed.
    if (!expK && a.join !== b.join && ["+", "-", "*"].includes(op)) {
      const r = litArith(op, a, b, null);
      if (r instanceof Lit) { r.join = true; r.derived = true; return r; }
    }
    // Q8: a constant count of 32 to 63 makes a constant left, a literal join among them, i64.
    if (["<<", ">>", ">>>"].includes(op) && b.i !== null && b.i >= 32n && b.i <= 63n && !expK) return arith(op, litTo(a, "i64"), litDefault(b));
    const at = (l: Lit, o: Lit) => expK && litHolds(l, expK) ? litTo(l, expK) : pairDefault(l, o);
    return arith(op, at(a, b), at(b, a));
  }
  if (a instanceof Lit && b instanceof Lit) return litArith(op, a, b, expK);
  let ka = a instanceof Lit ? null : numKind(a), kb = b instanceof Lit ? null : numKind(b);
  // With no destination, an integer constant that does not fit its `i32` peer is `i64`.
  if (!expK && (ka === null) !== (kb === null)) {
    const lit = (a instanceof Lit ? a : b) as Lit;
    // A tree over a literal join is typed by its arms, not its value (E9.1 does not list `if`).
    const joinTyped = lit.join && lit.derived && !lit.wideDec;
    if ((ka ?? kb) === "i32" && lit.i !== null && !joinTyped && !litHolds(lit, "i32") && !["<<", ">>", ">>>"].includes(op)) expK = "i64";
  }
  if (expK && (ka === null) !== (kb === null)) {
    const peer = (ka ?? kb)!, lit = (a instanceof Lit ? a : b) as Lit;
    if (peer !== expK && WIDENS[peer]?.includes(expK) && !litHolds(lit, peer)) {
      a = toKind(a, expK);
      b = toKind(b, expK);
      ka = kb = expK;
    }
  }
  if ((ka === null && !(a instanceof Lit)) || (kb === null && !(b instanceof Lit))) {
    throw new TypeFault(`operator ${op} on ${show(a)} and ${show(b)}`);
  }
  // E2.1: a literal operand adapts to the other operand; shifts adapt the count to the value.
  // A float constant meeting an integer operand computes at f64 (E2.2 with T2.2's default).
  const floatLit = (v: Val) => v instanceof Lit && v.f !== null;
  const k = ka === "i32" && floatLit(b) ? "f64" : kb === "i32" && floatLit(a) ? "f64" : ka && kb ? (["<<", ">>", ">>>"].includes(op) ? ka : wider(ka, kb)) : (ka ?? kb)!;
  // Q8 leaves a literal-join shift count's width beside a typed left open: the compiler reads a
  // join at its own default and a bare tree at the left's width, so a join whose readings differ is
  // a spec gap here.
  if (["<<", ">>", ">>>"].includes(op) && b instanceof Lit && b.join && b.i !== null && ka === "i64") {
    const d = litDefault(b);
    if (BigInt(d as number | bigint) !== wrap64(v64(b))) throw new Unsupported("spec gap: a literal-join shift count's width beside a typed i64 (Q8)");
  }
  const cnt = b;
  const x = toKind(a, k), y = ["<<", ">>", ">>>"].includes(op) ? toKind(cnt, k === "i64" ? (kb === "i32" || numKind(cnt) === "i32" ? "i32" : "i64") : k) : toKind(b, k);
  if (k === "i32") {
    const p = x as number, q = y as number;
    switch (op) {
      case "+": return (p + q) | 0;
      case "-": return (p - q) | 0;
      case "*": return Math.imul(p, q);
      case "/": throw new TypeFault(DIVIDES_FLOATS);
      case "~/": if (q === 0) throw new Trap("integer divide by zero"); if (p === I32_MIN && q === -1) throw new Trap("integer overflow"); return Math.trunc(p / q) | 0;
      case "%": if (q === 0) throw new Trap("integer divide by zero"); if (q === -1) return 0; return p % q | 0;
      case "&": return p & q;
      case "|": return p | q;
      case "^": return p ^ q;
      case "<<": return p << (q & 31);
      case ">>": return p >> (q & 31);
      case ">>>": return (p >>> (q & 31)) | 0;
    }
  } else if (k === "i64") {
    const p = x as bigint, q = typeof y === "number" ? BigInt(y) : y as bigint;
    switch (op) {
      case "+": return wrap64(p + q);
      case "-": return wrap64(p - q);
      case "*": return wrap64(p * q);
      case "/": throw new TypeFault(DIVIDES_FLOATS);
      case "~/": if (q === 0n) throw new Trap("integer divide by zero"); if (p === I64_MIN && q === -1n) throw new Trap("integer overflow"); return wrap64(p / q);
      case "%": if (q === 0n) throw new Trap("integer divide by zero"); if (q === -1n) return 0n; return p % q;
      case "&": return p & q;
      case "|": return p | q;
      case "^": return p ^ q;
      case "<<": return wrap64(p << (q & 63n));
      case ">>": return p >> (q & 63n);
      case ">>>": return wrap64(BigInt.asUintN(64, p) >> (q & 63n));
    }
  } else {
    const p = (x as Flt).v, q = (y as Flt).v, w = (x as Flt).w;
    const F = (r: number) => new Flt(w === 32 ? Math.fround(r) : r, w);
    switch (op) {
      case "+": return F(p + q);
      case "-": return F(p - q);
      case "*": return F(p * q);
      case "/": return F(p / q);
      case "%": return F(p % q);
    }
  }
  throw new TypeFault(`operator ${op} at ${k}`);
}

function compare(op: string, a: Val, b: Val): boolean {
  if (typeof a === "string" && typeof b === "string") {
    const c = cmpCodePoints(a, b);
    return op === "<" ? c < 0 : op === "<=" ? c <= 0 : op === ">" ? c > 0 : c >= 0;
  }
  let x: number | bigint, y: number | bigint;
  // A comparison is not a constant operator (E9.1): each side takes its default type first,
  // which is also where a radix constant becomes its i32 bit pattern.
  if (a instanceof Lit && b instanceof Lit) return compare(op, pairDefault(a, b), pairDefault(b, a));
  {
    const lit = a instanceof Lit ? a : b instanceof Lit ? b : null;
    const kt = lit === a ? numKind(b) : lit ? numKind(a) : wider(numKind(a) ?? "?", numKind(b) ?? "?");
    // An integer constant that no `i32` holds makes the comparison an `i64` one (E3.3, E2.2).
    const k = kt === "i32" && lit && lit.i !== null && !litHolds(lit, "i32") ? "i64" : kt;
    if (!k) throw new TypeFault(`comparison on ${show(a)} and ${show(b)}`);
    const p = toKind(a, k), q = toKind(b, k);
    x = p instanceof Flt ? p.v : p as number | bigint;
    y = q instanceof Flt ? q.v : q as number | bigint;
  }
  switch (op) {
    case "<": return x < y;
    case "<=": return x <= y;
    case ">": return x > y;
    default: return x >= y;
  }
}
function cmpCodePoints(a: string, b: string): number {
  const x = [...a], y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0)! - y[i].codePointAt(0)!;
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

function holdsNaN(v: Val, seen: Set<Val> = new Set()): boolean {
  if (v instanceof Flt) return Number.isNaN(v.v);
  if (seen.has(v)) return false;
  seen.add(v);
  if (Array.isArray(v)) return v.some((x) => holdsNaN(x, seen));
  return v instanceof Rec && [...v.f.values()].some((x) => holdsNaN(x, seen));
}

// E3.1: `==` on lists and records compares contents, whatever types the fields are declared at (T4.3). A pattern (`wide`, S7.6) meets two numbers
// of different types at the wider one. `seen` holds the pairs that it met, which count as equal.
function equal(a: Val, b: Val, wide = false, seen: Map<Val, Set<Val>> = new Map()): boolean {
  if (a === null || b === null) return a === b;
  if (typeof a === "string" || typeof b === "string") return a === b;
  if (typeof a === "boolean" || typeof b === "boolean") return a === b;
  const na = a instanceof Lit || numKind(a), nb = b instanceof Lit || numKind(b);
  if (na && nb) {
    if (a instanceof Lit && b instanceof Lit) return equal(pairDefault(a, b), pairDefault(b, a), true);
    // A float constant beside an integer meets it at the float (T2.5): it adopts no integer type.
    const floatLit = (l: Val, o: Val) => l instanceof Lit && l.i === null && (numKind(o) === "i32" || numKind(o) === "i64");
    // Two numbers of different types are never equal (E3.1): the checker refuses a pair it sees.
    if (!wide && !(a instanceof Lit) && !(b instanceof Lit) && numKind(a) !== numKind(b)) return false;
    const k = floatLit(a, b) || floatLit(b, a) ? "f64" : a instanceof Lit ? numKind(b)! : b instanceof Lit ? numKind(a)! : wider(numKind(a)!, numKind(b)!);
    const p = toKind(a, k), q = toKind(b, k);
    return p instanceof Flt ? p.v === (q as Flt).v : p === q;
  }
  if (seen !== null) {
    const met = seen.get(a) ?? new Set();
    if (met.has(b)) return true;
    seen.set(a, met.add(b));
  }
  // An object equals itself unless it holds a NaN (E3.1), also with a function in a hidden field.
  if (a === b && !holdsNaN(a)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length === 0 && b.length === 0) return builtShare(a, b);
    return a.length === b.length && a.every((x, i) => equal(x, b[i], wide, seen));
  }
  if (a instanceof Rec && b instanceof Rec) {
    if (a.f.size !== b.f.size) return false;
    for (const [k, v] of a.f) { if (!b.f.has(k) || !equal(v, b.f.get(k)!, wide, seen)) return false; }
    return true;
  }
  if (na || nb || Array.isArray(a) || Array.isArray(b) || a instanceof Rec || b instanceof Rec) return false;
  // A function pair `==` refuses (T8.4), reached through a record's hidden field, is unequal (T4.3).
  if (a instanceof Fn && b instanceof Fn) return false;
  throw new TypeFault(`== on ${show(a)} and ${show(b)}`);
}

// Whether some value is of both types that two empty lists were built at, where both are known (E3.1a).
function builtShare(a: Val[], b: Val[]): boolean {
  const x = builtAt.get(a), y = builtAt.get(b);
  return !x || !y || !sharing || sharing(x, y);
}
let sharing: ((x: { t: Ty; env: Env }, y: { t: Ty; env: Env }) => boolean) | null = null;

// A written key: a constant no declared key type reached takes its default.
function litDefault1(v: Val): Val { return v instanceof Lit ? litDefault(v) : v; }

// Keys equal by the key relation (T7.3) share one string: `==`, so a number keys by its type
// and value (`-0.0` is `0.0`'s, every NaN one key) and a record by its fields.
function keyOf(v: Val): string {
  if (v instanceof Lit) v = litDefault(v);
  if (typeof v === "string") return "s" + v;
  if (typeof v === "number") return "i" + v;
  if (typeof v === "bigint") return "l" + v;
  if (typeof v === "boolean") return "b" + v;
  if (v === null) return "null";
  if (v instanceof Flt) return (v.w === 64 ? "f" : "g") + (v.v === 0 ? 0 : v.v);
  if (Array.isArray(v)) return "[" + v.map(keyOf).join(",") + "]";
  if (v instanceof Rec) return "{" + [...v.f].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => k + ":" + keyOf(x)).join(",") + "}";
  // Two maps or sets are equal where they hold the same keys, in any order.
  if (v instanceof VSet) return (v.ident ? "===" : "") + "set" + [...v.m.keys()].sort().join(",");
  if (v instanceof VMap) return (v.ident ? "===" : "") + "map" + [...v.m].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, [, x]]) => k + "=>" + keyOf(x)).join(",");
  throw new TypeFault("map key " + show(v));
}

const utf8 = new TextEncoder();
const utf8d = new TextDecoder("utf-8", { fatal: true });
function bytes(s: string): Uint8Array { return utf8.encode(s); }

// ── the interpreter ────────────────────────────────────────────────────────────────

export class Interp {
  out: string[] = [];
  // Bytes `stdout.write` sent that no newline has ended yet; `print` and `writeLine` continue them.
  partial = "";
  // The program's output lines, a trailing partial one included (STD3.6: sent at the end).
  lines(): string[] { return this.partial === "" ? this.out : [...this.out, this.partial]; }
  steps = 0;
  depth = 0;
  // The values each empty-literal site was written, from an earlier run of the same program
  // (`prior`), and this run's own record of them; `asked` holds the sites an `is` read.
  writes = new Map<object, Val[]>();
  asked = new Set<object>();
  // `pins`: each site's writes in the program text, run or not, from an earlier run, in text
  // order. `scopes` are this run's executed bodies with their scopes, read by `textPins`;
  // `litFed` the sites a literal was pushed into while empty and unpinned.
  scopes: [Stmt[], Env][] = [];
  scopesOf = new Map<Stmt[], number>();
  litFed = new Set<object>();
  fuel: number;
  prior: Map<object, Val[]> | null;
  pins: Map<object, Val[]> | null;
  constructor(fuel = 5_000_000, prior: Map<object, Val[]> | null = null, pins: Map<object, Val[]> | null = null) {
    this.fuel = fuel; this.prior = prior; this.pins = pins;
    sharing = (x, y) => this.share(x.t, x.env, y.t, y.env);
  }

  // The writes the program text holds into each empty-literal site, resolved through the scopes
  // this run entered: a write in an arm not taken or a closure never called pins its list as an
  // executed one does (T6.1). A body is resolved in
  // at most its first 32 scopes; a written value that is neither a literal nor a name is not read.
  textPins(): Map<object, Val[]> {
    const found = new Map<object, { v: Val; line: number; key: string }[]>();
    // Every body is scanned first, so an `if` that narrows a nested block's receiver has marked it.
    for (const [body] of this.scopes) writesIn(body);
    for (const [body, env] of this.scopes) {
      for (const w of writesIn(body)) {
        // A write through a narrowed name is at the narrowed type, which the run's own write says.
        if (narrowedWrites.has(w.at)) continue;
        const o = env.lookup(w.recv)?.v;
        if (!(Array.isArray(o) || o instanceof VMap || o instanceof VSet) || builtAt.has(o)) continue;
        const site = siteOf.get(o);
        if (!site) continue;
        const ops = Array.isArray(o) ? ["push", "index"] : o instanceof VMap ? ["set", "index"] : ["add"];
        if (!ops.includes(w.op)) continue;
        const vals = w.args.map((a, i): Val | undefined => {
          if (a) { try { return this.eval(a, env, null); } catch { return undefined; } }
          const n = w.names[i];
          // A join's arm reading an element of a list nothing has written puts no constraint on the
          // join, so the written value is a remaining arm's.
          const unwrittenRead = (x: Expr) => {
            if (x.k !== "index" || x.e.k !== "id") return false;
            const l = env.lookup(x.e.name)?.v;
            return Array.isArray(l) && l.length === 0 && !builtAt.has(l) && !(this.pins?.get(siteOf.get(l) as object)?.length);
          };
          const rest = w.arms[i]?.filter((x) => !unwrittenRead(x));
          if (rest && rest.length && rest.length < w.arms[i]!.length && rest.every((x) => x.k !== "index")) {
            try { return this.eval(rest[0], env, null); } catch { return undefined; }
          }
          const v = n ? env.lookup(n)?.v : undefined;
          // An element of the list written back into it, by a loop the run never entered: the list
          // is written, at the read-only default element.
          return v === undefined && w.self[i] ? 0 : v;
        });
        if (vals.some((v) => v === undefined || v === VOID)) continue;
        const last = vals[vals.length - 1] as Val;
        const v: Val = o instanceof VMap ? new KV(vals[0] as Val, last) as unknown as Val : last;
        const xs = found.get(site) ?? [];
        const key = `${w.line}:${writeSig(v)}:${vals.map((x) => show(x as Val)).join(",")}`;
        if (xs.some((x) => x.key === key)) continue;
        xs.push({ v, line: w.line, key });
        found.set(site, xs);
      }
    }
    return new Map([...found].map(([s, xs]) => [s, xs.sort((a, b) => a.line - b.line).map((x) => x.v)]));
  }

  // The numeric kind a site's first text write fixes (a map's value), or null.
  pinKind(site: object): string | null {
    let w: Val | KV | undefined = this.pins?.get(site)?.[0];
    if (w instanceof KV) w = w.v;
    return w === undefined ? null : numKind(w instanceof Lit ? litDefault(w) : w);
  }

  // A literal written into an empty site container: at the kind its text writes fix, once known.
  pinLit(o: object, v: Val): Val {
    const site = builtAt.has(o) ? undefined : siteOf.get(o);
    if (!(v instanceof Lit) || !site) return v;
    const k = this.pinKind(site);
    if (k) return litTo(v, k);
    this.litFed.add(site);
    return v;
  }

  // Records a write into a site container, the record `is` over an empty one answers by.
  wrote(o: object, w: Val) {
    const site = builtAt.has(o) ? undefined : siteOf.get(o);
    if (!site) return;
    const ws = this.writes.get(site) ?? [];
    ws.push(w);
    this.writes.set(site, ws);
  }


  tick(n = 1) { if ((this.steps += n) > this.fuel) throw new Unsupported("fuel exhausted (oracle step budget)"); }

  // ── types: resolution, conformance, delivery ──
  // S2.3: the fields of a record under construction's annotation, a `let` with no initialiser not
  // yet assigned whole or field by field; null for any other binding.
  consFields(b: Box | null | undefined, env: Env): { name: string; ty: Ty }[] | null {
    if (!b || !b.unset || !b.ty) return null;
    let t: Ty;
    try { t = this.resolve(b.ty, env); } catch { return null; }
    return t.k === "rec" ? t.fields : null;
  }
  // S2.3: `finish r` is the record when every field is assigned, else null.
  finish(e: Extract<Expr, { k: "call" }>, env: Env): Val {
    const a = e.args[0]?.e;
    const b = a && a.k === "id" ? env.lookup(a.name) : undefined;
    if (!b) throw new TypeFault("finish of no binding");
    if (!b.unset) return b.v;
    const fs = this.consFields(b, env), r = b.v;
    return fs && r instanceof Rec && fs.every((f) => r.f.has(f.name)) ? r : null;
  }
  resolve(t: Ty, env: Env, seen = 0): Ty {
    if (t.k === "inter") {
      // One reduced type per intersection, so the walks that memoise by type see the same object.
      let m = meetOf.get(t);
      if (!m) { m = this.meet(t, env); meetOf.set(t, m); }
      return this.resolve(m, env, seen + 1);
    }
    if (t.k === "typeof") return this.resolve(this.typeofTy(t.path, env), env, seen + 1);
    if (t.k !== "name") return t;
    // M5.3: a declared `type` shadows a built-in type of its name; a type parameter does not yet.
    const d = env.lookupTy(t.name);
    if (BUILTIN_TY.has(t.name) && (!d || d === "param")) return t;
    if (isSetName(t.name) && !d) return t;
    if (d === "param") return ANY;
    if (!d) throw new Unsupported("unknown type " + t.name);
    if (seen > 50) throw new Unsupported("alias depth");
    // T9.4: an alias's parameters are substituted by its arguments, or erased to `any`.
    if (!d.params.length) return this.resolve(d.ty, env, seen + 1);
    // A parameter spelled as a builtin type binds nothing: `type B<i32> = { v: i32 }` keeps `i32`.
    const m = new Map(d.params.map((p, i) => [p, t.args[i] ?? ANY] as [string, Ty]).filter(([p]) => !BUILTIN_TY.has(p)));
    return this.resolve(subst(d.ty, m), env, seen + 1);
  }
  // T3.5: an intersection reduced to the type it names: records merge their fields (a field
  // both name takes the meet of its types), and a literal union keeps the members no `!T` names.
  meet(t: Extract<Ty, { k: "inter" }>, env: Env): Ty {
    const pos = t.arms.filter((a) => a.k !== "not").map((a) => this.resolve(a, env));
    const neg = t.arms.filter((a) => a.k === "not").map((a) => this.canonTy((a as Extract<Ty, { k: "not" }>).t, env));
    let out: Ty;
    if (pos.length && pos.every((a) => a.k === "rec")) {
      const fields: { name: string; ty: Ty; opt: boolean }[] = [];
      for (const r of pos as Extract<Ty, { k: "rec" }>[]) {
        for (const f of r.fields) {
          const i = fields.findIndex((g) => g.name === f.name);
          if (i < 0) fields.push({ ...f });
          else {
            const same = (() => { try { return this.canonTy(fields[i].ty, env) === this.canonTy(f.ty, env); } catch { return false; } })();
            fields[i] = { name: f.name, ty: same ? f.ty : { k: "inter", arms: [fields[i].ty, f.ty] }, opt: fields[i].opt && f.opt };
          }
        }
      }
      out = { k: "rec", fields };
    } else if (pos.length === 1) out = pos[0];
    else if (pos.length === 2 && this.canonTy(pos[0], env) === this.canonTy(pos[1], env)) out = pos[0];
    else throw new Unsupported("intersection of " + pos.map((a) => a.k).join(" & "));
    if (!neg.length) return out;
    const arms = out.k === "union" ? this.unionArms(out, env) : [out];
    return { k: "union", arms: arms.filter((a) => !neg.includes(this.canonTy(a, env))) };
  }
  withParams(env: Env, ps: string[]): Env {
    const e = new Env(env);
    for (const p of ps) e.types.set(p, "param");
    return e;
  }

  // T3.4: whether the value fits the type. `memo` breaks cycles through recursive types.
  // `exact` is the `is` test. A record with more fields than the type fits it there too (T3.4, the
  // owner's OPEN-QUESTIONS Q2 (a)), as a delivery does (T4.6).
  fits(v: Val, t: Ty, env: Env, memo = new Set<unknown>(), exact = false): boolean {
    // A container's walk costs fuel, so a long chain re-checked at each delivery ends in the
    // step budget rather than hanging the run.
    if (typeof v === "object" && v !== null) this.tick();
    if (exact && v instanceof Rec && t.k === "name" && this.nominalTy(t, env) && brandOf.get(v) !== t.name) return false;
    t = this.resolve(t, env);
    switch (t.k) {
      case "name":
        switch (t.name) {
          case "any": case "unknown": return true;
          case "never": return false;
          case "void": return v === VOID;
          case "boolean": return typeof v === "boolean";
          case "string": return typeof v === "string";
          case "i32": return typeof v === "number" || (v instanceof Lit && v.i !== null && v.i >= BigInt(I32_MIN) && v.i <= BigInt(I32_MAX));
          case "u8": case "i8": case "u16": case "i16": {
            const [, , lo, hi] = SUBWORD[t.name];
            return typeof v === "number" && v >= lo && v <= hi;
          }
          case "i64": return typeof v === "bigint" || (v instanceof Lit && v.i !== null);
          case "f64": return (v instanceof Flt && v.w === 64) || (v instanceof Lit && v.f !== null);
          case "f32": return v instanceof Flt && v.w === 32;
          // A set's element type is read off its elements, as a list's is.
          case "Set": case "IdentitySet": return v instanceof VSet && v.ident === (t.name === "IdentitySet") && (t.args.length !== 1 || [...v.m.values()].every((x) => this.fits(x, t.args[0], env, memo, exact)));
        }
        throw new Unsupported("type " + t.name);
      case "null": return v === null;
      // `resolve` reduces an intersection, so only a bare negation reaches here.
      case "inter": return t.arms.every((a) => this.fits(v, a, env, memo, exact));
      case "not": return !this.fits(v, t.t, env, memo, exact);
      case "typeof": return this.fits(v, this.typeofTy(t.path, env), env, memo, exact);
      case "lit":
        if (typeof t.v === "bigint") {
          if ((typeof v === "number" || typeof v === "bigint") && BigInt(v) === t.v) {
            // A subject with an arm of the literal's own type passes only that arm (T3.3).
            const base = t.v >= -2147483648n && t.v <= 2147483647n ? "i32" : "i64";
            const vk = typeof v === "number" ? "i32" : "i64";
            return !(exact && this.litOwnArms.has(base) && vk !== base);
          }
          if (v instanceof Lit && v.i === t.v) return true;
          // `is` tests an integer literal type by value, so a float holding it fits: an `f32` only
          // where no `f64` arm is the member `==` reads the literal at (T3.4).
          const f = v instanceof Flt ? (v.w === 32 && this.litOwnArms.has("f64") ? null : v.v) : v instanceof Lit && v.f !== null ? v.f : null;
          return exact && this.litByValue && f !== null && Number.isInteger(f) && BigInt(f) === t.v;
        }
        if (typeof t.v === "string" && t.v.startsWith("\u0000float:")) return v instanceof Flt && v.v === Number(t.v.slice(7));
        return v === t.v;
      case "union": return t.arms.some((a) => this.fits(v, a, env, memo, exact));
      case "list": {
        if (!Array.isArray(v)) return false;
        const key = [v, t];
        if ([...memo].some((m) => (m as unknown[])[0] === v && (m as unknown[])[1] === t)) return true;
        memo.add(key);
        // An `is` over an empty list at any depth reads the type it was built at (ruling 4.4),
        // passing where either element type holds the other's.
        const bl = exact && v.length === 0 ? builtAt.get(v) : undefined;
        if (bl) {
          const bt = this.resolve(bl.t, bl.env);
          if (bt.k === "list") return this.subTy(t.el, env, bt.el, bl.env) || this.subTy(bt.el, bl.env, t.el, env);
        }
        // A `readonly` view reads each scalar element at its own element type.
        const el = t.el;
        const read = (x: Val) => t.ro && (typeof x === "number" || typeof x === "bigint" || x instanceof Flt || x instanceof Lit) ? this.convert(x, el, env) : x;
        // Each element walked costs fuel, scalars too, so a long buffer re-checked at every
        // delivery ends in the step budget instead of a quadratic walk.
        this.tick(v.length >> 3);
        return v.every((x) => this.fits(read(x), el, env, memo, exact));
      }
      case "map":
        if (!(v instanceof VMap) || v.ident !== !!t.ident) return false;
        // An `is` over an empty map, at any depth, reads the type it was built at (ruling 4.4).
        if (exact && v.m.size === 0 && builtAt.has(v)) {
          const bt = builtAt.get(v)!;
          const b = this.resolve(bt.t, bt.env);
          if (b.k === "map") return this.canonTy(b.key, bt.env) === this.canonTy(t.key, env) && (this.subTy(t.val, env, b.val, bt.env) || this.subTy(b.val, bt.env, t.val, env));
        }
        return [...v.m.values()].every(([k, x]) => this.fits(k, t.key, env, memo, exact) && this.fits(x, t.val, env, memo, exact));
      case "rec": {
        if (!(v instanceof Rec)) return false;
        // A record built at this type still fits it: its field stores converted at the field types.
        const bt = exact ? undefined : builtAt.get(v);
        if (bt && (this.resolve(bt.t, bt.env) === t || this.canonTy(bt.t, bt.env) === this.canonTy(t, env))) return true;
        if ([...memo].some((m) => (m as unknown[])[0] === v && (m as unknown[])[1] === t)) return true;
        memo.add([v, t]);
        // T4.6, T3.4: extra fields are allowed (width subtyping); a nullable field may be absent (T4.4).
        // Completion fills an absent nullable field only at a record literal's delivery to a type
        // naming it, never in a test (field-completion-coercion): a test reads an absent field as
        // filled only on a record that names no field the type lacks.
        const had = exact ? declaredFields.get(v) : undefined;
        // A held record keeps its own numbers, which a delivery converts at each read (`held`).
        const fitsField = (x: Val, ft: Ty): boolean => {
          if (this.fits(x, ft, env, memo, exact)) return true;
          if (exact || !held.has(v) || !(typeof x === "number" || typeof x === "bigint" || x instanceof Flt)) return false;
          try { return this.fits(this.convert(x, ft, env), ft, env, memo, exact); } catch { return false; }
        };
        return t.fields.every((f) => v.f.has(f.name) ? fitsField(v.f.get(f.name)!, f.ty) : (f.opt || ((had ? had.has(f.name) : !exact || [...v.f.keys()].every((k) => t.fields.some((g) => g.name === k))) && this.fits(null, f.ty, env, memo, exact))));
      }
      case "fn": {
        if (v instanceof Bi) return true;
        if (!(v instanceof Fn)) return false;
        // An `is` reads the signature the value was delivered at; a delivery fits by adapting.
        const tag = exact ? deliveredFn.get(v) : undefined;
        // An untagged function answers by its written signature, where an unwritten part adapts.
        if (tag === undefined) {
          if (!exact || t.k !== "fn" || v.decl.tparams.length > 0) return true;
          return this.sigFits(v, t, env);
        }
        try {
          if (this.canonTy(t, env) === tag) return true;
          // T3.4: `is` asks whether the function fits, as one that gives an `i32` fits `=> i32 | null`.
          const at = deliveredTy.get(v);
          return !!at && at.t.params.length === t.params.length && this.subTy(at.t.ret, at.env, t.ret, env)
            && t.params.every((p, i) => this.subTy(p, env, at.t.params[i], at.env));
        } catch { return true; }
      }
    }
  }

  // The arm of `st` that is a type parameter bound to a record type `v` belongs to, when
  // `st` is a union holding one.
  boundParamArm(st: Ty | null, v: Val, env: Env): Ty | null {
    if (!st || st.k !== "union" || !(v instanceof Rec)) return null;
    // Only where it is the union's one arm of the value's kind; with two, the value's own tag decides.
    let kinds: Ty[];
    try { kinds = this.unionArms(st, env).map((a) => this.resolve(a, env)).filter((r) => r.k === "rec"); } catch { return null; }
    if (kinds.length !== 1) return null;
    for (const a of st.arms) {
      if (a.k !== "name" || a.args.length) continue;
      const d = env.lookupTy(a.name);
      if (!d || d === "param" || d.params.length || !d.bound) continue;
      const r = this.resolve(d.ty, env);
      if (r.k === "rec") return d.ty;
    }
    return null;
  }

  // ── the per-instance table (instance-typed oracle O1/O2) ──
  instFrames: { decl: FnDecl; callee: string; key: string }[] = [];
  // A call's instance key: each un-annotated parameter at its argument's type, and each type
  // parameter the call binds, in declaration order (`name=type`, `;`-joined); none when the
  // callee is neither a hole function nor generic.
  instKey(d: FnDecl, env: Env, bind: Map<string, Ty> | null): { decl: FnDecl; callee: string; key: string } {
    const parts: string[] = [];
    for (const t of d.tparams) { const b = bind?.get(t); if (b) { try { parts.push(`${t}=${this.canonTy(b, env)}`); } catch { parts.push(`${t}=?`); } } }
    for (const p of d.params) if (!p.ty) parts.push(`${p.name}=${this.valTyStr(env.vars.get(p.name)?.v ?? null)}`);
    return { decl: d, callee: `${d.name}@${d.line}`, key: parts.join(";") };
  }
  // T11: the binding type `typeof` names: an annotation where the binding has one (T2.5's chosen
  // width included), a literal `const`'s literal type, a field's declared type, and otherwise
  // `any`, which delivers the value as it is (the checker has already typed the place).
  typeofTy(path: string[], env: Env): Ty {
    const b = env.lookup(path[0]);
    let t: Ty = ANY;
    if (b?.ty) t = b.ty;
    else if (b && b.init && !b.mut && (b.init.k === "str" || b.init.k === "int")) {
      t = { k: "lit", v: b.init.v };
    }
    for (const f of path.slice(1)) {
      if (t === ANY) return ANY;
      const r = this.resolve(t, env);
      if (r.k !== "rec") return ANY;
      const fd = r.fields.find((x) => x.name === f);
      if (!fd) return ANY;
      t = fd.ty;
    }
    return t;
  }
  // A value's type as the table spells it: the type it was built or delivered at where it has one.
  valTyStr(v: Val): string {
    if (v === null) return "null";
    if (typeof v === "boolean") return "boolean";
    if (typeof v === "string") return "string";
    if (v instanceof Lit) return numKind(litDefault(v)) ?? "?";
    const k = numKind(v);
    if (k) return k;
    if (v instanceof Fn) return deliveredFn.get(v) ?? this.fnDeclTy(v.decl);
    const b = builtAt.get(v as object);
    if (b) { try { return this.canonTy(b.t, b.env); } catch { /* below */ } }
    if (v instanceof Rec) return deliveredAt.get(v) ?? "{record}";
    if (Array.isArray(v)) return v.length ? `(${this.valTyStr(v[0])})[]` : "[] (open)";
    if (v instanceof VMap) return "Map (open)";
    return "?";
  }
  // Records an allocation or lambda made inside an instance's frame.
  instSite(kind: string, line: number | undefined, col: number | undefined, obj: object) {
    if (!instanceLog.on || !this.instFrames.length) return;
    const f = this.instFrames[this.instFrames.length - 1];
    instanceLog.sites.push({ callee: f.callee, key: f.key, site: `${kind}@${line ?? "?"}:${col ?? "?"}`, obj, interp: this });
  }
  // The table: one line per (callee, key, site, built-at type), sorted, after the run settled types.
  instTable(): string[] {
    const out = new Set<string>();
    for (const s of instanceLog.sites) {
      if (s.interp !== this) continue;
      const o = s.obj as Val;
      const tys = o instanceof Fn ? [...(deliveredAs.get(o) ?? [deliveredFn.get(o) ?? this.fnDeclTy(o.decl)])] : [this.valTyStr(o)];
      for (const ty of tys) out.add(`${s.callee}\t${s.key}\t${s.site}\t${ty}`);
    }
    return [...out].sort();
  }
  fnDeclTy(d: FnDecl): string {
    return "(" + d.params.map((p) => p.ty ? showTy(p.ty) : "_").join(", ") + ") => " + (d.ret ? showTy(d.ret) : "_");
  }

  // Whether `e`'s static type names a type parameter. E6.2 refuses a constant shift count at or
  // above the operand's width at each instantiation, so such a shift in a checked generic
  // body runs at a wider instance even where the oracle cannot see which one.
  paramTyped(e: Expr, env: Env): boolean {
    if (e.k === "bin") return this.paramTyped(e.l, env) || this.paramTyped(e.r, env);
    try { const t = this.staticTy(e, env); return !!t && mentionsParam(t, env); } catch { return false; }
  }
  // A read of `e` that honours a place a deep `is` rebound (S1), else an ordinary read.
  placeRead(e: Expr, env: Env): Val {
    const pk = placeKey(e);
    const pv = pk === null ? undefined : env.lookupPlace(pk);
    return pv !== undefined ? pv : this.eval(e, env, null);
  }
  // Whether `t` is one of the arms `x`'s static type names: then `is` is an arm-tag test, not a
  // shape walk (`d: J | i32` holding `9` is not a `J`).
  isOwnArm(x: Expr, t: Ty, env: Env): boolean {
    try {
      const st = this.staticTy(x, env);
      if (!st) return false;
      const want = this.canonTy(t, env);
      const top = st.k === "union" ? st.arms : this.resolve(st, env).k === "union" ? (this.resolve(st, env) as Extract<Ty, { k: "union" }>).arms : [st];
      return top.some((a) => this.canonTy(a, env) === want);
    } catch { return false; }
  }
  // Whether `x`'s static type is a `Json`-shaped union: a string-keyed map arm, a list arm and a
  // float arm.
  jsonSubject(x: Expr, env: Env): boolean {
    let st: Ty | null;
    try { st = this.staticTy(x, env); } catch { return false; }
    if (!st) return false;
    env = tyHome.get(st) ?? env;
    let arms: Ty[];
    try { const r = this.resolve(st, env); if (r.k !== "union") return false; arms = this.unionArms(r, env).map((a) => this.resolve(a, env)); } catch { return false; }
    const strMap = arms.some((a) => a.k === "map" && a.key.k === "name" && a.key.name === "string");
    const list = arms.some((a) => a.k === "list");
    const f = arms.some((a) => a.k === "name" && a.name === "f64");
    return strMap && list && f;
  }
  // The shape walk: whether `v` matches `t` and, if so, the copy built at `t` (S1). An integer
  // field takes an integral, in-range number only (S2); an absent key matches a field that
  // admits `null` and reads as `null` (S3); a record matches a map by its keys.
  deepWalk(v: Val, t: Ty, env: Env, depth: number): { ok: boolean; v: Val } {
    const no = { ok: false, v: null as Val };
    if (depth > 64) return no;
    let r: Ty;
    try { r = this.resolve(t, env); } catch { return no; }
    const num = v instanceof Flt ? v.v : typeof v === "number" ? v : typeof v === "bigint" ? Number(v) : v instanceof Lit ? Number(v.i ?? v.f) : null;
    switch (r.k) {
      case "null": return v === null ? { ok: true, v: null } : no;
      case "lit": return this.fits(v, r, env, new Set(), true) ? { ok: true, v } : no;
      case "union": {
        for (const a of r.arms) { const w = this.deepWalk(v, a, env, depth + 1); if (w.ok) return w; }
        return no;
      }
      case "name": {
        if (r.name === "string") return typeof v === "string" ? { ok: true, v } : no;
        if (r.name === "boolean") return typeof v === "boolean" ? { ok: true, v } : no;
        if (r.name === "f64" || r.name === "f32") return num !== null ? { ok: true, v: new Flt(r.name === "f32" ? Math.fround(num) : num, r.name === "f32" ? 32 : 64) } : no;
        if (r.name === "i32" || r.name === "i64") {
          if (num === null || !Number.isInteger(num)) return no;
          if (r.name === "i32") return num >= I32_MIN && num <= I32_MAX ? { ok: true, v: num } : no;
          const b = BigInt(num);
          return b >= I64_MIN && b <= I64_MAX && Number.isSafeInteger(num) ? { ok: true, v: b } : no;
        }
        return this.fits(v, r, env, new Set(), true) ? { ok: true, v } : no;
      }
      case "list": {
        if (!Array.isArray(v)) return no;
        const out: Val[] = [];
        for (const x of v) { const w = this.deepWalk(x, r.el, env, depth + 1); if (!w.ok) return no; out.push(w.v); }
        builtAt.set(out, { t: r, env });
        return { ok: true, v: out };
      }
      case "map": {
        if (!(v instanceof VMap)) return no;
        const m = new VMap();
        for (const [key, [k, x]] of v.m) { const w = this.deepWalk(x, r.val, env, depth + 1); if (!w.ok) return no; m.m.set(key, [k, w.v]); }
        builtAt.set(m, { t: r, env });
        return { ok: true, v: m };
      }
      case "rec": {
        if (v instanceof Rec) return this.fits(v, r, env, new Set(), true) ? { ok: true, v } : no;
        if (!(v instanceof VMap)) return no;
        const f = new Map<string, Val>();
        for (const fd of r.fields) {
          const e = v.m.get(keyOf(fd.name));
          if (!e) { if (fd.opt || this.fits(null, fd.ty, env)) { f.set(fd.name, null); continue; } return no; }
          const w = this.deepWalk(e[1], fd.ty, env, depth + 1);
          if (!w.ok) return no;
          f.set(fd.name, w.v);
        }
        const rec = new Rec(f);
        deliveredAt.set(rec, this.canonTy(r, env));
        return { ok: true, v: rec };
      }
      default: return no;
    }
  }

  // Whether an `is` compares a float with an integer literal type by value.
  litByValue = true;
  // The `i32`, `i64` and `f64` types among an `is` subject's arms, so an integer literal tests its
  // own type's arm only when the subject has one (T3.3), and an `f32` beside `f64` never (T3.4).
  litOwnArms: Set<string> = new Set();

  // Whether `a` and `b` are two empty lists that members of the types of `x` and `y` link, each sharing a value with
  // the next (E3.1b). Links inside the members are not looked for.
  linked(a: Val, b: Val, x: Expr, y: Expr, env: Env): boolean {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length || b.length) return false;
    const from = builtAt.get(a), to = builtAt.get(b);
    if (!from || !to) return false;
    let rest: Ty[] = [];
    for (const e of [x, y]) {
      try {
        const t = this.staticTy(e, env), r = t && this.resolve(t, env);
        if (r) rest = rest.concat(r.k === "union" ? r.arms : [r]);
      } catch { /* a type that is not known links nothing */ }
    }
    for (const near = [from]; near.length;) {
      const at = near.pop()!;
      if (this.share(at.t, at.env, to.t, to.env)) return true;
      const next = rest.filter((t) => this.share(at.t, at.env, t, env));
      rest = rest.filter((t) => !next.includes(t));
      near.push(...next.map((t) => ({ t, env })));
    }
    return false;
  }
  // Whether some value is of both `a` and `b` by the pair rules of E3.1a; what is not resolved counts as one.
  share(a: Ty, ea: Env, b: Ty, eb: Env, open: [Ty, Ty][] = []): boolean {
    let ra: Ty, rb: Ty;
    try {
      // A nominal type's values are of no other type (T10.2).
      if (this.nominalTy(a, ea) || this.nominalTy(b, eb)) return this.canonTy(a, ea) === this.canonTy(b, eb);
      ra = this.resolve(a, ea);
      rb = this.resolve(b, eb);
    } catch { return true; }
    if (open.length > 40 || open.some(([x, y]) => x === ra && y === rb)) return true;
    const on: [Ty, Ty][] = [...open, [ra, rb]];
    if (ra.k === "union") return ra.arms.some((x) => this.share(x, ea, rb, eb, on));
    if (rb.k === "union") return rb.arms.some((y) => this.share(ra, ea, y, eb, on));
    if (ra.k === "list" && rb.k === "list") return this.share(ra.el, ea, rb.el, eb, on);
    if (ra.k === "map" && rb.k === "map") return this.share(ra.key, ea, rb.key, eb, on) && this.share(ra.val, ea, rb.val, eb, on);
    if (ra.k === "rec" && rb.k === "rec") {
      const other = rb.fields;
      return ra.fields.length === other.length && ra.fields.every((f) => {
        const g = other.find((x) => x.name === f.name);
        return g !== undefined && this.share(f.ty, ea, g.ty, eb, on);
      });
    }
    // Code reads a small integer as an `i32`.
    const read = (t: Ty): Ty => t.k === "name" && ["u8", "i8", "u16", "i16"].includes(t.name) ? { k: "name", name: "i32", args: [] } : t;
    const x = read(ra), y = read(rb);
    return this.subTy(x, ea, y, eb) || this.subTy(y, eb, x, ea);
  }
  // Whether every value of `a` is a value of `b`: a literal type or a union of them by its
  // members, a record by its fields (width), anything else by its canonical spelling.
  subTy(a: Ty, ea: Env, b: Ty, eb: Env, open: [Ty, Ty][] = []): boolean {
    let ra: Ty, rb: Ty;
    try { ra = this.resolve(a, ea); rb = this.resolve(b, eb); } catch { return false; }
    try { if (this.canonTy(ra, ea) === this.canonTy(rb, eb)) return true; } catch { /* by shape */ }
    // A recursive type meets its own pair again: the pair being judged is assumed.
    if (open.length > 40 || open.some(([x, y]) => x === ra && y === rb)) return true;
    if (ra.k === "union") return ra.arms.every((x) => this.subTy(x, ea, rb, eb, [...open, [ra, rb]]));
    if (ra.k === "lit") {
      if (typeof ra.v !== "bigint") return this.fits(ra.v, rb, eb);
      try { return this.fits(this.convert(new Lit(ra.v, null, 0), rb, eb), rb, eb); } catch { return false; }
    }
    if (rb.k === "union") return rb.arms.some((y) => this.subTy(ra, ea, y, eb, [...open, [ra, rb]]));
    if (ra.k === "list" && rb.k === "list") return this.subTy(ra.el, ea, rb.el, eb, [...open, [ra, rb]]);
    if (ra.k === "map" && rb.k === "map") return !ra.ident === !rb.ident && this.canonTy(ra.key, ea) === this.canonTy(rb.key, eb) && this.subTy(ra.val, ea, rb.val, eb, [...open, [ra, rb]]);
    if (ra.k === "rec" && rb.k === "rec") {
      return rb.fields.every((g) => { const f = ra.fields.find((x) => x.name === g.name); return f ? this.subTy(f.ty, ea, g.ty, eb, [...open, [ra, rb]]) : g.opt; });
    }
    if (rb.k === "name" && ra.k === "null") return false;
    return false;
  }

  // T9.11: the type this instance gives the type parameter `e` names, or null when `e` is a value.
  typeSubject(e: Expr, env: Env): Ty | null {
    if (e.k !== "id" || env.lookup(e.name)) return null;
    const d = env.lookupTy(e.name);
    if (!d || (d !== "param" && !d.bound)) return null;
    const t = d === "param" ? this.instanceOfParams({ k: "name", name: e.name, args: [] }, env) : d.ty;
    if (!t) throw new Unsupported("a type parameter's instance");
    return t;
  }
  // T9.11b: whether the type argument `t` fits the pattern `p`; a `new` type fits only its own name.
  typeFits(t: Ty, p: Ty, env: Env): boolean {
    if (this.nominalTy(t, env) || this.nominalTy(p, env)) return this.nominalTy(t, env) && this.nominalTy(p, env) && this.canonTy(t, env) === this.canonTy(p, env);
    return this.subTy(t, env, p, env);
  }

  // T3.4 tests the value, but `is` on an empty container decides by the type it was built at
  // (owner ruling 4.4, #8222): its annotation, or the first union arm an empty literal reached.
  // A container never delivered at a declared type is open and matches vacuously, unless the
  // program writes it: then it answers by what is written there. `exact` asks for the
  // type's record shapes exactly; without it a record conforms by width.
  isTest(v: Val, t: Ty, env: Env, exact = true): boolean {
    // N2.7: `y is T` tests against the type `T` is instantiated at, read off a parameter declared
    // `T` that holds a scalar or a list of known type; otherwise the instance is not known here.
    if (mentionsParam(t, env)) {
      const inst = this.instanceOfParams(t, env);
      if (!inst) throw new Unsupported("`is` on a type parameter");
      t = inst;
    }
    const r = this.fits(v, t, env, new Set(), exact);
    const empty = (Array.isArray(v) && v.length === 0) || ((v instanceof VMap || v instanceof VSet) && v.m.size === 0);
    const lb = empty && !builtAt.has(v as object) ? literalBuilt.get(v as object) : undefined;
    const built = empty ? (builtAt.get(v as object) ?? (lb ? { t: lb, env } : undefined)) : undefined;
    if (built) {
      const x = this.resolve(t, env);
      const arms = x.k === "union" ? x.arms : [x];
      const want = this.canonTy(built.t, built.env);
      if (arms.some((a) => this.canonTy(a, env) === want)) return true;
      // `is K[]` tests every element, and an empty list has none, where every `K` could be an
      // element of the list as built.
      const bt = this.resolve(built.t, built.env);
      if (Array.isArray(v) && bt.k === "list") {
        return arms.some((a) => {
          const ra = this.resolve(a, env);
          return ra.k === "list" && (this.subTy(ra.el, env, bt.el, built.env) || this.subTy(bt.el, built.env, ra.el, env));
        });
      }
      // A narrower map tests its values, and an empty one has none (maps/is-narrower-map-tests-values).
      if (v instanceof VMap && bt.k === "map") {
        return arms.some((a) => {
          const ra = this.resolve(a, env);
          if (ra.k !== "map") return false;
          try { if (this.canonTy(ra.key, env) !== this.canonTy(bt.key, built.env)) return false; } catch { return false; }
          return this.subTy(ra.val, env, bt.val, built.env) || this.subTy(bt.val, built.env, ra.val, env);
        });
      }
      return false;
    }
    // An empty container the program writes, later or in code that never runs, is not open: it
    // answers by every value written there.
    const site = empty ? siteOf.get(v as object) : undefined;
    if (site) {
      this.asked.add(site);
      const k = this.pinKind(site);
      const lit = (w: Val) => w instanceof Lit ? (k ? litTo(w, k) : litDefault(w)) : w;
      const xs = [...this.prior?.get(site) ?? [], ...this.pins?.get(site) ?? []] as (Val | KV)[];
      const x = this.resolve(t, env);
      const fit = (w: Val, ty: Ty) => this.fits(w, ty, env, new Set(), true);
      if (xs.length && x.k === "list" && Array.isArray(v)) return xs.every((w) => fit(lit(w as Val), x.el));
      if (xs.length && x.k === "map" && v instanceof VMap) {
        return xs.every((w) => w instanceof KV && fit(w.k instanceof Lit ? litDefault(w.k) : w.k, x.key) && fit(lit(w.v), x.val));
      }
      if (xs.length && x.k === "name" && isSetName(x.name) && x.args.length === 1 && v instanceof VSet) {
        return xs.every((w) => fit(w instanceof Lit ? litDefault(w) : w as Val, x.args[0]));
      }
    }
    return r;
  }

  // Integer literal `v` compared with `peer`, of a number union: read at the member a delivery
  // lands it in, so `==` compares numbers of one type (E3.1, T3.1): with an integer member the one
  // `is` would test (T3.3), else `f64` over `f32` (T3.4).
  litAtUnion(v: Val, peer: Expr, env: Env): Val {
    if (!(v instanceof Lit) || v.i === null) return v;
    let arms: Ty[] = [];
    try {
      const st = this.staticTy(peer, env);
      const rs = st ? this.resolve(st, env) : null;
      arms = rs && rs.k === "union" ? this.unionArms(rs, env) : [];
    } catch { return v; }
    const has = (k: string) => arms.some((a) => a.k === "name" && a.name === k);
    // A radix constant is read as a delivery there reads it (T2.3).
    if (v.radix && ["i32", "i64", "f32", "f64"].filter(has).length > 1) {
      const bits = has("i64") && isWideLeaf(v);
      v = radixDecimal(v, has("i64"));
      if (bits) return toKind(v, "i64");
      if (!litHolds(v, has("i64") ? "i64" : "i32")) return has("f64") ? toKind(v, "f64") : has("f32") ? toKind(v, "f32") : v;
    }
    if (has("i32") && litHolds(v, "i32")) return toKind(v, "i32");
    if (has("i64") && litHolds(v, "i64")) return toKind(v, "i64");
    if (has("i32") || has("i64") || arms.some((a) => a.k === "lit" && typeof a.v === "bigint")) return v;
    if (has("f64")) return toKind(v, "f64");
    return has("f32") ? toKind(v, "f32") : v;
  }

  // `v is t`: the value fits `t` exactly; a record that fits no arm of its
  // static union exactly takes the first arm it conforms to by width, so a value of static type
  // `U` always has an arm. The operand's static type is `staticTy`'s.
  isArm(v: Val, opnd: Expr, t: Ty, env: Env): boolean {
    // A subject with an integer arm tests that arm against an integer literal; only one with no
    // integer arm compares a float by value. The subject's type is read once per node.
    let intArm = intArmOf.get(opnd);
    let ownArms = intOwnArmsOf.get(opnd);
    if (intArm === undefined || ownArms === undefined) {
      ownArms = new Set();
      try {
        const st = this.staticTy(opnd, env);
        const rs = st ? this.resolve(st, env) : null;
        // The subject's type where it is tested: the arms flow removed before the test are gone.
        const gone = new Set((isExcludedOf.get(opnd) ?? []).flatMap((t) => this.unionArms(t, env).map((a) => this.canonTy(a, env))));
        const arms = (!rs ? [] : rs.k === "union" ? this.unionArms(rs, env) : [rs]).filter((a) => !gone.has(this.canonTy(a, env)));
        // An integer literal arm owns its literal too.
        intArm = arms.some((a) => (a.k === "name" && ["i32", "i64", "u8", "u16", "u32", "i8", "i16"].includes(a.name)) || (a.k === "lit" && typeof a.v === "bigint"));
        for (const a of arms) if (a.k === "name" && (a.name === "i32" || a.name === "i64" || a.name === "f64")) ownArms.add(a.name);
      } catch { intArm = false; }
      intArmOf.set(opnd, intArm);
      intOwnArmsOf.set(opnd, ownArms);
    }
    this.litByValue = !intArm;
    this.litOwnArms = ownArms;
    // Over a box whose arm is a bound type parameter, a record answers by that arm's tag:
    // a structurally fitting type that is not the arm is not it (the instance's exact key), where T3.4 alone would test its fields.
    const st = this.staticTy(opnd, env);
    const boxArm = v instanceof Rec ? this.boundParamArm(st, v, env) : null;
    if (boxArm) { try { return this.canonTy(boxArm, env) === this.canonTy(t, env); } catch { /* by value */ } }
    let testTy = t;
    if (mentionsParam(testTy, env)) {
      const inst = this.instanceOfParams(testTy, env);
      if (inst) testTy = inst;
    }
    if (st && !mentionsParam(st, env) && !mentionsParam(testTy, env)) {
      const armsOf = (ty: Ty): Ty[] => {
        if (this.nominalTy(ty, env)) return [ty];
        const r = this.resolve(ty, env);
        return r.k === "union" ? this.unionArms(r, env) : [ty];
      };
      const sArms = armsOf(st);
      const tArms = armsOf(testTy);
      if (sArms.some((a) => this.hasNominal(a, env)) || tArms.some((a) => this.hasNominal(a, env))) {
        // T10.2: a value equal to a literal beside a nominal type is the literal.
        const held = sArms.filter((s) => this.fits(v, s, env));
        const lits = held.filter((s) => this.resolve(s, env).k === "lit");
        const keep = tArms.filter((r) => (lits.length ? lits : held).some((s) => this.brandCompat(s, r, env)));
        if (keep.length === 0) return false;
        testTy = keep.length === 1 ? keep[0] : { k: "union", arms: keep };
      }
    }
    let hit: boolean;
    try { hit = this.isTest(v, testTy, env, true); } finally { this.litByValue = true; this.litOwnArms = new Set(); }
    if (hit) return true;
    if (!(v instanceof Rec) || this.resolve(t, env).k !== "rec") return false;
    const stv = st ?? this.staticTy(opnd, env);
    const u = stv ? this.resolve(stv, env) : null;
    if (!u || u.k !== "union" || mentionsParam(u, env)) {
      // No union in view (a hole function handed it back): the arm the value took in its union.
      const held = stv ? undefined : this.heldArm(v);
      return held !== undefined && held === this.canonTy(t, env);
    }
    const arms = this.unionArms(u, env);
    if (arms.some((a) => this.isTest(v, a, env, true))) return false;
    const w = this.fallbackArm(v, arms, env, opnd);
    return w !== null && this.canonTy(w, env) === this.canonTy(t, env);
  }

  hasNominal(t: Ty, env: Env, depth = 0): boolean {
    if (depth > 8) return false;
    if (this.nominalTy(t, env)) return true;
    const r = this.resolve(t, env);
    if (r.k === "union") return r.arms.some((a) => this.hasNominal(a, env, depth + 1));
    if (r.k === "list") return this.hasNominal(r.el, env, depth + 1);
    if (r.k === "map") return this.hasNominal(r.key, env, depth + 1) || this.hasNominal(r.val, env, depth + 1);
    return false;
  }

  brandCompat(s: Ty, t: Ty, env: Env, depth = 0): boolean {
    if (depth > 8) return true;
    const sn = this.nominalTy(s, env);
    const tn = this.nominalTy(t, env);
    if (sn || tn) {
      if (sn && !tn) {
        const rt = this.resolve(t, env);
        if (rt.k === "lit") return true;
      }
      if (!sn || !tn) return false;
      try { return this.canonTy(s, env) === this.canonTy(t, env); } catch { return false; }
    }
    const rs = this.resolve(s, env);
    const rt = this.resolve(t, env);
    if (rs.k === "list" && rt.k === "list") return this.brandCompat(rs.el, rt.el, env, depth + 1);
    if (rs.k === "map" && rt.k === "map") return this.brandCompat(rs.key, rt.key, env, depth + 1) && this.brandCompat(rs.val, rt.val, env, depth + 1);
    return true;
  }

  // The arm of `arms` a record that fits none exactly takes: the record type it was delivered at,
  // when that is one of them; else the first record arm it conforms to by width.
  // An identifier operand reads its binding's arm; another reads the record type it was last
  // delivered at. A nominal arm takes no width-conforming record.
  fallbackArm(v: Rec, arms: Ty[], env: Env, opnd: Expr | null): Ty | null {
    const b = opnd && opnd.k === "id" ? env.lookup(opnd.name) : null;
    const at = b && b.ty ? b.arm : deliveredAt.get(v);
    const own = at === undefined ? undefined : arms.find((a) => this.canonTy(a, env) === at);
    if (own) return own;
    return arms.find((a) => this.resolve(a, env).k === "rec" && !this.nominalTy(a, env) && this.isTest(v, a, env, false)) ?? null;
  }

  // Records on a record entering a binding typed `ty` that union and the arm it takes there (`arm`),
  // for `heldArm` to read once its static type is lost. Returns `arm`.
  noteArm(v: Val, arm: string | undefined, ty: Ty | null, env: Env): string | undefined {
    if (v instanceof Rec && ty && !mentionsParam(ty, env)) {
      try { if (this.resolve(ty, env).k === "union") unionAtOf.set(v, { arm, ty, env }); } catch { /* none */ }
    }
    return arm;
  }

  // The arm a record took in the union binding it last entered: its noted arm, else the arm `is`
  // gives it there (an exact fit, then the first width-conforming record arm). Undefined if none.
  heldArm(v: Rec): string | undefined {
    const at = unionAtOf.get(v);
    if (!at) return undefined;
    if (at.arm !== undefined) return at.arm;
    try {
      const arms = this.unionArms(this.resolve(at.ty, at.env), at.env);
      const x = arms.find((a) => this.isTest(v, a, at.env, true)) ?? this.fallbackArm(v, arms, at.env, null);
      return x ? this.canonTy(x, at.env) : undefined;
    } catch { return undefined; }
  }

  // Whether `t` names a type declared `new`.
  nominalTy(t: Ty, env: Env): boolean {
    let cur = t;
    for (let i = 0; i < 8 && cur.k === "name"; i++) {
      const d = env.lookupTy(cur.name);
      if (!d || d === "param") return false;
      if (d.nominal) return true;
      if (d.bound) { cur = d.ty; continue; }
      return false;
    }
    return false;
  }

  // The arm a record delivered from `src` (read in `srcEnv`) into a binding typed `ty` takes there:
  // its static type when that is an arm, else the arm of the union binding it is handed on from.
  entryArm(v: Val, src: Expr | null, srcEnv: Env, ty: Ty | null, env: Env): string | undefined {
    if (!(v instanceof Rec) || !ty || !src || mentionsParam(ty, env)) return undefined;
    const u = this.resolve(ty, env);
    if (u.k !== "union") return undefined;
    const arms = this.unionArms(u, env).map((a) => this.canonTy(a, env));
    if (src.k === "id") {
      const sb = srcEnv.lookup(src.name);
      if (sb && sb.arm !== undefined && arms.includes(sb.arm)) return sb.arm;
    }
    const st = this.staticTy(src, srcEnv);
    if (!st || mentionsParam(st, srcEnv)) return undefined;
    // A call into another module has a static type named in that module, not in the caller's.
    let c: string;
    try { c = this.canonTy(st, srcEnv); } catch { return undefined; }
    return arms.includes(c) ? c : undefined;
  }

  // Union `u`'s arms resolved, a nested union's in its place; a nominal arm keeps its name.
  unionArms(u: Ty, env: Env, depth = 0): Ty[] {
    const r = this.resolve(u, env);
    if (r.k !== "union" || depth > 20) return [r];
    return r.arms.flatMap((a) => this.nominalTy(a, env) ? [a] : this.unionArms(a, env, depth + 1));
  }

  // The declared type an operand reads at, where its spelling names one: a variable's, a field of
  // a record so typed, a list element or map value, a cast's target, a call's declared result;
  // else null.
  staticTy(e: Expr, env: Env, depth = 0): Ty | null {
    if (depth > 20) return null;
    switch (e.k) {
      case "id": {
        const b = env.lookup(e.name);
        return b?.ty ?? (b?.init ? this.staticTy(b.init, env, depth + 1) : null);
      }
      case "as": return e.mode === "as?" ? { k: "union", arms: [e.ty, { k: "null" }] } : e.ty;
      // An object literal is a record of its fields' static types, when every one has one.
      case "obj": {
        const fields = e.fields.map((f) => ({ name: f.name, ty: this.staticTy(f.e, env, depth + 1), opt: false }));
        return fields.every((f) => f.ty) ? { k: "rec", fields: fields as { name: string; ty: Ty; opt: boolean }[] } : null;
      }
      case "member": {
        const o = this.staticTy(e.e, env, depth + 1);
        if (!o || mentionsParam(o, env)) return null;
        // Through a union, the one record arm that names the field (a read under `is` reaches it).
        let arms: Ty[];
        try { arms = this.unionArms(o, env); } catch { return null; }
        const recs = arms.filter((a) => a.k === "rec" && a.fields.some((x) => x.name === e.name));
        if (recs.length !== 1) return null;
        const r = recs[0] as Extract<Ty, { k: "rec" }>;
        const f = r.fields.find((x) => x.name === e.name);
        return f && !f.opt ? f.ty : null;
      }
      case "index": {
        const o = this.staticTy(e.e, env, depth + 1);
        if (!o || mentionsParam(o, env)) return null;
        const r = this.resolve(o, env);
        if (r.k === "list") return r.el;
        return r.k === "map" ? { k: "union", arms: [r.val, { k: "null" }] } as Ty : null;
      }
      case "call": {
        // A call `f(..)`, or a method-style call `x.f(..)` of a function taking `self`.
        const name = e.f.k === "id" ? e.f.name : e.f.k === "member" ? e.f.name : null;
        if (name === null) return null;
        const fns = env.lookupFns(name, e.f.k !== "id")?.filter((f) => e.f.k === "id" || f.decl.params[0]?.name === "self");
        const box = e.f.k === "id" ? env.lookup(name) : null;
        const fn = fns && fns.length === 1 ? fns[0] : box && box.v instanceof Fn ? box.v : null;
        if (!fn || fn.decl.tparams.length || !fn.decl.ret) return null;
        // A result type declared in another module names that module's types.
        if (topEnv(fn.env) !== topEnv(env)) tyHome.set(fn.decl.ret, fn.env);
        return fn.decl.ret;
      }
      default: return null;
    }
  }

  // The arm of a union of function types that function value `v` takes (T8.3): of those it fits, the one with the
  // same parameters, then the one with its result, else the only one. Null where that isn't known here.
  fnArm(v: Fn, arms: FnTy[], env: Env): FnTy | null {
    const d = v.decl, own = d.params.length;
    const written = (t: Ty | null) => t && !d.tparams.some((p) => mentions(t, p)) ? t : null;
    const ret = written(d.ret);
    const isVoid = (t: Ty) => { const x = this.resolve(t, env); return x.k === "name" && x.name === "void"; };
    const allowed = arms.filter((a) =>
      d.params.every((p, i) => {
        const t = written(p.ty);
        return i < a.params.length ? p.rest || !t || this.goes(a.params[i], env, t, v.env) : p.opt || !!p.def || p.rest;
      }) && (!ret || isVoid(a.ret) || this.goes(ret, v.env, a.ret, env)));
    // Parameters are left out, as if written `_`, only where what is written fits no arm otherwise.
    const full = allowed.filter((a) => a.params.length <= own);
    const left = full.length ? full : allowed;
    if (left.length < 2) return left[0] ?? null;
    const gives = left.map((a) => d.ret ? ret : this.bodyTy(d, a, v.env, env));
    const known = gives.every((g) => g !== null);
    const fit = left.filter((a, i) => !known || isVoid(a.ret) || this.goes(gives[i]!, v.env, a.ret, env));
    const same = (x: Ty, ex: Env, y: Ty, ey: Env) => { try { return this.canonTy(x, ex) === this.canonTy(y, ey); } catch { return false; } };
    // `a?: i32` has the type `i32 | null`, or `i32` if only that agrees.
    const near = (bare: boolean) => fit.filter((a) => (!full.length || a.params.length === own) && d.params.every((p, i) => {
      const t = written(p.ty);
      if (!t || i >= a.params.length) return true;
      if (same(t, v.env, a.params[i], env)) return true;
      try { return bare && p.opt && this.canonNoNull(t, v.env) === this.canonTy(a.params[i], env); } catch { return false; }
    }));
    const exact = near(false), agree = exact.length ? exact : near(true);
    if (agree.length === 1) return agree[0];
    if (!known) return null;
    const by = agree.filter((a) => same(gives[left.indexOf(a)]!, v.env, a.ret, env));
    return by.length === 1 ? by[0] : agree.length === 0 && fit.length === 1 ? fit[0] : null;
  }

  // Whether every value of `a` converts to `b`: a subtype, or a number that widens exactly (T3.6).
  goes(a: Ty, ea: Env, b: Ty, eb: Env): boolean {
    if (this.subTy(a, ea, b, eb)) return true;
    try {
      const to = this.unionArms(b, eb).map((x) => this.canonTy(x, eb));
      return this.unionArms(a, ea).every((x) => {
        const n = this.canonTy(x, ea);
        return this.subTy(x, ea, b, eb) || n === "i32" && (to.includes("i64") || to.includes("f64")) || n === "f32" && to.includes("f64");
      });
    } catch { return false; }
  }

  // The type of what `d` gives where its unwritten parameters are arm `a`'s, read off a body that is one
  // expression. Null for any other body, and where the expression's type isn't plain.
  bodyTy(d: FnDecl, a: FnTy, own: Env, env: Env): Ty | null {
    let e: Expr | null = null;
    if (!Array.isArray(d.body)) e = d.body;
    else if (d.body.length === 1) { const s = d.body[0]; if (s.k === "return" || s.k === "expr") e = s.e; }
    if (!e) return null;
    const inner = new Env(own);
    d.params.forEach((p, i) => inner.vars.set(p.name, { v: null, ty: p.ty ?? (i < a.params.length ? this.closeTy(a.params[i], env, []) : null), mut: false }));
    return this.plainTy(e, inner);
  }
  plainTy(e: Expr, env: Env): Ty | null {
    const name = (n: string): Ty => ({ k: "name", name: n, args: [] });
    switch (e.k) {
      case "int": return !e.radix && e.v <= BigInt(I32_MAX) ? name("i32") : null;
      case "float": return name("f64");
      case "str": case "interp": return name("string");
      case "bool": case "is": return name("boolean");
      case "null": return { k: "null" };
      case "bin": {
        if (["==", "!=", "===", "!==", "<", "<=", ">", ">=", "&&", "||"].includes(e.op)) return name("boolean");
        const l = this.plainTy(e.l, env), r = this.plainTy(e.r, env);
        if (!l || !r || !["+", "-", "*"].includes(e.op)) return null;
        const [x, y] = [this.canonTy(l, env), this.canonTy(r, env)];
        if (x === y && (["i32", "f64"].includes(x) || x === "string" && e.op === "+")) return l;
        return [x, y].every((n) => n === "i32" || n === "f64") ? name("f64") : null;
      }
      case "id": case "member": case "index": return this.staticTy(e, env);
      default: return null;
    }
  }

  // Whether function value `v`'s own signature fits function type `t`: the arity, and each written
  // parameter and result equal to `t`'s; an unwritten one is a hole that adapts, and `null` of an optional one is left out.
  sigFits(v: Fn, t: Extract<Ty, { k: "fn" }>, env: Env): boolean {
    const d = v.decl;
    if (d.params.length !== t.params.length) return false;
    const same = (a: Ty, b: Ty) => { try { return this.canonTy(a, v.env) === this.canonTy(b, env); } catch { return false; } };
    return d.params.every((p, i) => !p.ty || same(p.ty, t.params[i]) || p.opt && this.canonNoNull(p.ty, v.env) === this.canonNoNull(t.params[i], env)) && (!d.ret || same(d.ret, t.ret));
  }

  // The same of `t` without `null`.
  canonNoNull(t: Ty, env: Env): string {
    try { return this.unionArms(t, env).map((a) => this.canonTy(a, env)).filter((a) => a !== "null").sort().join(" | "); } catch { return showTy(t); }
  }

  // A spelling of `t` that two equal types share: aliases resolved, union arms and record fields
  // in sorted order (`string | i32` and `i32 | string` are one type).
  canonTy(t: Ty, env: Env, depth = 0): string {
    if (depth > 20) return showTy(t);
    const r = this.resolve(t, env);
    const c = (x: Ty) => this.canonTy(x, env, depth + 1);
    switch (r.k) {
      case "union": return [...new Set(r.arms.map(c))].sort().join(" | ");
      case "list": return "(" + c(r.el) + ")[]";
      case "map": return (r.ident ? "===" : "") + "{[" + c(r.key) + "]: " + c(r.val) + "}";
      case "rec": return "{" + r.fields.map((f) => f.name + (f.opt ? "?" : "") + ": " + c(f.ty)).sort().join(", ") + "}";
      case "name": return r.args.length ? r.name + "<" + r.args.map(c).join(", ") + ">" : r.name;
      case "fn": return "(" + r.params.map(c).join(", ") + ") => " + c(r.ret);
      default: return showTy(r);
    }
  }

  // The arm of the declared type `t` the container `v` is built at: `t` itself, or the first
  // union arm of its kind that holds it.
  containerArm(v: Val, t: Ty, env: Env): Ty | null {
    const r = this.resolve(t, env);
    for (const a of r.k === "union" ? r.arms : [r]) {
      const x = this.resolve(a, env);
      const kind = Array.isArray(v) ? x.k === "list" : v instanceof VMap ? x.k === "map" : v instanceof Rec ? x.k === "rec" : x.k === "name" && isSetName(x.name);
      if (kind && this.fits(v, x, env)) return x;
    }
    return null;
  }

  // `l + r`: a numeric element of one side widens to the element type the other side was built
  // at, when that type holds every element so converted.
  concatLists(l: Val[], r: Val[]): Val[] {
    const scalar = (x: Val) => typeof x === "number" || typeof x === "bigint" || x instanceof Flt || x instanceof Lit;
    const at = (into: Val[], from: Val[]): Val[] | null => {
      const b = builtAt.get(into);
      if (!b || b.t.k !== "list" || mentionsParam(b.t, b.env)) return null;
      const el = b.t.el;
      const out = from.map((x) => scalar(x) ? this.convert(x, el, b.env) : x);
      return out.every((x) => this.fits(x, el, b.env)) ? out : null;
    };
    const rr = at(l, r), ll = at(r, l);
    const widens = (out: Val[] | null, from: Val[]) => !!out && out.some((x, i) => x !== from[i]);
    if (widens(ll, l) && !widens(rr, r)) return [...ll!, ...r];
    if (rr) return [...l, ...rr];
    if (ll) return [...ll, ...r];
    return [...l, ...r];
  }

  // The numeric member a value delivered to `t` converts to, or null for none (T2.6).
  numTarget(v: Val, t: Ty, env: Env): string | null {
    t = this.resolve(t, env);
    // A union alias nested as an arm contributes its own members (Q58).
    let arms: Ty[];
    try { arms = t.k === "union" ? this.unionArms(t, env).map((a) => this.resolve(a, env)) : [t]; } catch { arms = t.k === "union" ? t.arms.map((a) => this.resolve(a, env)) : [t]; }
    const names = arms.filter((a) => a.k === "name" && NUMERIC.has(a.name)).map((a) => (a as { name: string }).name);
    // An arm that is an erased type parameter binds to the value's own type: no conversion.
    if (t.k === "union" && arms.some((a) => a.k === "name" && a.name === "any")) return null;
    const k = v instanceof Lit ? null : numKind(v);
    if (k && names.includes(k)) return null;
    if (v instanceof Lit) {
      const order = v.f !== null ? ["f64", "f32", "i32", "i64"] : ["i32", "i64", "f64", "f32", "u8"];
      for (const o of order) {
        if (!names.includes(o)) continue;
        try { litTo(v, o); return o; } catch { /* try the next member */ }
      }
      return names.length ? names[0] : null;
    }
    if (k === "i32") return names.includes("i64") ? "i64" : names.includes("f64") ? "f64" : null;
    if (k === "f32") return names.includes("f64") ? "f64" : null;
    return null;
  }

  // The `readonly` list type expression `x` is read at, past `| null`, through a binding or an
  // element of one, or null: a read through it converts to the view's element type.
  roListTyOf(x: Expr, env: Env): Extract<Ty, { k: "list" }> | null {
    let t: Ty | null | undefined = null;
    if (x.k === "id") t = env.lookup(x.name)?.ty;
    else if (x.k === "index") t = this.roListTyOf(x.e, env)?.el;
    if (!t) return null;
    let r: Ty;
    try { r = this.resolve(t, env); } catch { return null; }
    if (r.k === "union") {
      const ls = r.arms.map((a) => { try { return this.resolve(a, env); } catch { return a; } }).filter((a) => a.k === "list");
      if (ls.length !== 1) return null;
      r = ls[0];
    }
    return r.k === "list" && r.ro ? r : null;
  }

  // Type `t` of a place without a written type: an `i32` for a small integer (T1.3b).
  grown(t: Ty, env: Env): Ty {
    let r: Ty;
    try { r = this.resolve(t, env); } catch { return t; }
    const i32: Ty = { k: "name", name: "i32", args: [] };
    const isSmall = (x: Ty) => x.k === "name" && x.name in SUBWORD;
    if (isSmall(r)) return i32;
    return r.k === "union" && r.arms.some(isSmall) ? { ...r, arms: r.arms.map((a) => isSmall(a) ? i32 : a) } : t;
  }

  // A delivery: convert per T2.6 (in place for a fresh container), then check the value fits.
  deliver(v: Val, t: Ty | null, env: Env, what: string): Val {
    if (!t) return v instanceof Lit ? litDefault(v) : v;
    v = this.convert(v, t, env);
    if (!this.fits(v, t, env)) throw new TypeFault(`${what}: ${show(v)} does not fit ${showTy(t)}`);
    if (v instanceof Rec && !mentionsParam(t, env) && this.resolve(t, env).k === "rec") {
      deliveredAt.set(v, this.canonTy(t, env));
      declaredFields.set(v, new Set((this.resolve(t, env) as Extract<Ty, { k: "rec" }>).fields.map((f) => f.name)));
    }
    return v instanceof Lit ? litDefault(v) : v;
  }
  // T3.1: of the list arms `arms` whose element every value of `vs` fits, the one whose element
  // each has, else the nearest (a lossless widening before a further one, an integer before a
  // float), a nested list by its elements; null when none fits or the values are not numbers.
  listArmFor(arms: Extract<Ty, { k: "list" }>[], vs: Val[], env: Env): Extract<Ty, { k: "list" }> | null {
    const nm = (t: Ty): Ty => { try { return this.resolve(t, env); } catch { return t; } };
    const kindOf = (v: Val): string | null => v instanceof Lit ? (v.i !== null ? "int" : "float") : numKind(v);
    const widens = (a: string, b: string) => (a === "i32" && (b === "i64" || b === "f64")) || (a === "f32" && b === "f64");
    const isInt = (k: string) => k === "i32" || k === "i64";
    const fitsEl = (v: Val, t: Ty, exact: boolean): boolean => {
      const r = nm(t);
      if (Array.isArray(v)) return r.k === "list" && v.every((x) => fitsEl(x, r.el, exact));
      const k = kindOf(v);
      if (!k || r.k !== "name") return false;
      if (k === "int") return !exact && (isInt(r.name) || r.name === "f64" || r.name === "f32");
      if (k === "float") return !exact && (r.name === "f64" || r.name === "f32");
      return k === r.name || (!exact && widens(k, r.name));
    };
    const nearer = (a: Ty, b: Ty): boolean => {
      const ra = nm(a), rb = nm(b);
      if (ra.k === "list" && rb.k === "list") return nearer(ra.el, rb.el);
      if (ra.k !== "name" || rb.k !== "name" || ra.name === rb.name) return false;
      if (widens(ra.name, rb.name)) return true;
      if (widens(rb.name, ra.name)) return false;
      return isInt(ra.name) && (rb.name === "f64" || rb.name === "f32");
    };
    if (vs.length === 0 || vs.some((v) => !Array.isArray(v) && !kindOf(v))) return null;
    const own = arms.filter((a) => vs.every((v) => fitsEl(v, a.el, true)));
    if (own.length) return own[0];
    const fits = arms.filter((a) => vs.every((v) => fitsEl(v, a.el, false)));
    return fits.find((a) => !fits.some((b) => b !== a && nearer(b.el, a.el))) ?? null;
  }

  convert(v: Val, t: Ty, env: Env, depth = 0): Val {
    if (depth > 40) return v;
    if (v instanceof Rec && t.k === "name" && !brandOf.has(v) && this.nominalTy(t, env)) brandOf.set(v, t.name);
    if (v instanceof Rec && t.k === "name" && !namedAt.has(v) && !BUILTIN_TY.has(t.name)) namedAt.set(v, { name: t.name, env });
    // A container's walk costs fuel, so a quadratic rebuild (a long chain re-delivered each step)
    // ends in the step budget rather than hanging the run.
    if (typeof v === "object" && v !== null) this.tick();
    // An existing list delivered to a `readonly` list type is a live view of it, read at the view's
    // element type: it is not rebuilt, so the source keeps its own type.
    if (Array.isArray(v) && (builtAt.has(v) || boundList.has(v))) {
      const rt = this.resolve(t, env);
      if (rt.k === "list" && rt.ro) return v;
    }
    // the first declared type a container meets is the type it is built at (ruling 4.4)
    // A callee's type parameter is erased to `any` while an argument is built in the caller's scope:
    // a type that mentions one fixes nothing.
    if ((Array.isArray(v) || v instanceof VMap || v instanceof VSet || v instanceof Rec) && !builtAt.has(v) && !mentionsParam(t, env) && !mentions(t, "any")) {
      const arm = this.containerArm(v, t, env);
      if (arm) builtAt.set(v, { t: arm, env });
    }
    const r = this.resolve(t, env);
    // An integer constant delivered at a union holding its own literal type stays in that arm,
    // not the union's float member, through a nested or alias union too (T3.1).
    const lm = v instanceof Lit ? this.litMemberOf(v, r, env) : null;
    if (lm !== null && v instanceof Lit) {
      if (lm === v.i && !v.radix) return v;
      // The member's value, read as the decimal it is, not a radix pattern a use re-reads.
      const m = new Lit(lm, null, 0);
      m.wideDec = lm < BigInt(I32_MIN) || lm > BigInt(I32_MAX);
      return m;
    }
    // T2.3: beside several number types a radix literal is the value its digits spell, and a tree
    // over one computes exactly, as a decimal tree does: the result is that value, a decimal.
    if (v instanceof Lit && v.i !== null && typeof v.radix === "number" && v.radix > 0 && r.k === "union") {
      let names: string[] = [];
      try { names = this.unionArms(r, env).flatMap((a) => this.unionArms(this.resolve(a, env), env)).map((a) => this.resolve(a, env)).filter((a) => a.k === "name").map((a) => (a as { name: string }).name); } catch { /* none */ }
      if (new Set(names.filter((n) => ["i32", "i64", "f32", "f64"].includes(n))).size > 1) {
        const d = radixDecimal(v, names.includes("i64")), x = d.i!;
        if (names.includes("i64") && isWideLeaf(v)) return toKind(d, "i64");
        // A value no `i64` holds lands on a float member, as a decimal one does (T3.1).
        const floats = names.includes("f64") || names.includes("f32");
        if (x !== wrap64(x) && !floats) throw new TypeFault(`constant ${x} fits no member of i32 | i64`);
        v = d;
      }
    }
    const nk = (v instanceof Lit || numKind(v)) ? this.numTarget(v, r, env) : null;
    if (nk) return toKind(v, nk);
    if (v instanceof Lit) return v;
    // T8.3: a function at a union takes one arm, at that arm's type. One whose result decides and can't be
    // read here stays untagged.
    if (r.k === "union" && v instanceof Fn && !mentionsParam(r, env)) {
      let arms: FnTy[] = [];
      try { arms = this.unionArms(r, env).filter((a) => a.k === "fn") as FnTy[]; } catch { /* none */ }
      const arm = arms.length === 1 ? arms[0] : this.fnArm(v, arms, env);
      if (arm) return this.convert(v, arm, env, depth + 1);
      if (arms.length) return v;
    }
    if (r.k === "union" && v instanceof Fn && v.decl.params.some((p) => !p.ty)) return v;
    if (r.k === "union") {
      // T8.3: a function lands in the one function arm, at that arm's type.
      const fns = v instanceof Fn ? r.arms.filter((a) => this.resolve(a, env).k === "fn") : [];
      if (fns.length === 1) return this.convert(v, fns[0], env, depth + 1);
      if (this.fits(v, r, env)) return v;
      for (const a of r.arms) {
        const c = this.convert(v, a, env, depth + 1);
        if (this.fits(c, a, env)) return c;
      }
      return v;
    }
    // A function value delivered to a function type is called at that type (T8.3): an unwritten
    // parameter takes the destination's parameter type and an unwritten result its result. Each
    // delivery is its own value, so two handles delivered at two signatures keep apart.
    if (r.k === "fn" && v instanceof Fn) {
      // The lambda runs in its own scope, so a type the destination names through a bound type
      // parameter is spelled out first.
      const rc0 = this.closeTy(r, env, []);
      const rf = rc0 && rc0.k === "fn" ? rc0 : r;
      let w: Fn = v;
      // A generic function delivered to a closed function type runs at the instance the
      // destination binds: its type parameters are unified
      // against the destination's parameter and result types and substituted.
      if (v.decl.tparams.length && !mentionsParam(rf, env)) {
        const m = new Map<string, Ty>();
        try {
          v.decl.params.forEach((p, i) => { if (p.ty && i < rf.params.length) this.unifyTy(p.ty, rf.params[i], v.decl.tparams, m, v.env); });
          if (v.decl.ret) this.unifyTy(v.decl.ret, rf.ret, v.decl.tparams, m, v.env);
        } catch { m.clear(); }
        if (m.size === v.decl.tparams.length) {
          const params = v.decl.params.map((p) => p.ty ? { ...p, ty: subst(p.ty, m) } : p);
          const inst = new Env(v.env);
          for (const [p, ty] of m) inst.types.set(p, { params: [], ty, bound: true });
          w = new Fn({ ...v.decl, tparams: [], params, ret: v.decl.ret ? subst(v.decl.ret, m) : rf.ret }, inst);
          fnOrigin.set(w, fnOrigin.get(v) ?? v);
        }
      }
      const fill = !mentionsParam(rf, env) && (!v.decl.ret || v.decl.params.some((p, i) => !p.ty && !p.rest && i < rf.params.length));
      if (fill) {
        try {
          const params = v.decl.params.map((p, i) => !p.ty && !p.rest && i < rf.params.length && !mentions(rf.params[i], "any") ? { ...p, ty: rf.params[i], taken: true } : p);
          for (const p of params) if (p.ty) this.resolve(p.ty, v.env);
          this.resolve(rf.ret, v.env);
          w = new Fn({ ...v.decl, params, ret: v.decl.ret ?? rf.ret }, v.env);
          fnOrigin.set(w, fnOrigin.get(v) ?? v);
        } catch { /* as it is */ }
      }
      if (!mentionsParam(rf, env)) {
        try {
          const tag = this.canonTy(rf, env);
          // The delivered handle is tagged, never the source value another place still holds.
          if (w === v) {
            w = new Fn(v.decl, v.env);
            fnOrigin.set(w, fnOrigin.get(v) ?? v);
          }
          deliveredFn.set(w, tag);
          deliveredTy.set(w, { t: rf, env });
          if (instanceLog.on) { const seen = deliveredAs.get(v) ?? new Set<string>(); seen.add(tag); deliveredAs.set(v, seen); }
        } catch { /* untagged */ }
      }
      return w;
    }
    if (r.k === "list" && Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) v[i] = this.convert(v[i], r.el, env, depth + 1);
      // A list whose constants fit only once converted is built at the type they converted to.
      if (!builtAt.has(v) && !mentionsParam(t, env) && !mentions(t, "any") && this.fits(v, r, env)) builtAt.set(v, { t: r, env });
    } else if (r.k === "rec" && v instanceof Rec) {
      for (const f of r.fields) {
        const x = v.f.get(f.name);
        if (held.has(v) && (typeof x === "number" || typeof x === "bigint" || x instanceof Flt)) continue;
        // A held record's constant field was typed where the record was built, at its default; a
        // later view reads it without re-typing it (only a fresh literal adopts).
        if (held.has(v) && x instanceof Lit) { v.f.set(f.name, litDefault(x)); continue; }
        if (v.f.has(f.name)) v.f.set(f.name, this.convert(v.f.get(f.name)!, f.ty, env, depth + 1));
        else if (!f.opt && this.fits(null, f.ty, env)) v.f.set(f.name, null); // completion
      }
    } else if (r.k === "map" && v instanceof VMap) {
      // A key that keeps its identity keeps its place, so a walk of the map does not visit it again.
      for (const [id, [k, x]] of [...v.m]) {
        const ck = this.convert(k, r.key, env, depth + 1);
        const key = keyFor(v, ck);
        if (key !== id) v.m.delete(id);
        v.m.set(key, [v.m.get(key)?.[0] ?? ck, this.convert(x, r.val, env, depth + 1)]);
      }
    }
    return v;
  }

  // Whether `x` calls a named function whose result is the `null` type, declared or as checked.
  callsNullFn(x: Expr | null, env: Env): boolean {
    if (!x || x.k !== "call" || x.f.k !== "id") return false;
    const fns = env.lookupFns(x.f.name);
    if (!fns || fns.length !== 1) return false;
    const d = fns[0].decl;
    if (!d.ret) return Array.isArray(d.body) && returnsOnlyNull(d.body);
    try { return this.resolve(d.ret, fns[0].env).k === "null"; } catch { return false; }
  }

  // ── programs ──
  run(src: string, prog = parse(src), dir: string | null = null): string[] {
    // The ambient names live a scope above the module, so a declaration of one shadows it.
    collectConstNames(prog);
    scanIsFlow(prog);
    const ambient = new Env(null);
    installBuiltins(ambient);
    const env = new Env(ambient);
    env.dir = dir;
    try {
      this.execBlock(prog, env);
    } catch (x) {
      // E8.2: a bare `as` propagates null, which the module's top level has no function to return.
      if (x instanceof NullOut) throw new TypeFault("a bare `as` failed at the top level, where nothing returns its null");
      throw x;
    }
    return this.out;
  }

  // A name declared further down an enclosing scope, read before its declaration ran: a literal
  // `const` (or a `const` copying one) is its value, anything else traps.
  earlyRead(name: string, env: Env): Val | undefined {
    for (let e: Env | null = env; e; e = e.parent) {
      const s = e.pending.get(name);
      if (!s) continue;
      // A `null` const has one value, so it is that value wherever it is read.
      const lit = (x: Expr | null): boolean => !!x && (isConstTree(x) || x.k === "null" || (x.k === "id" && (
        e!.pending.has(x.name) ? lit(e!.pending.get(x.name)!.e) : (() => { const b = e!.lookup(x.name); return !!b && !b.mut && (b.v instanceof Lit || b.v === null); })()
      )));
      // A copy of a constant is that constant as written, read at its use's width.
      if (s.kind === "const" && !s.ty && lit(s.e)) return s.e!.k === "id" ? (e.pending.has(s.e!.name) ? this.earlyRead(s.e!.name, e)! : e.lookup(s.e!.name)!.v) : this.eval(s.e!, e, null);
      // A `const` whose initializer is a call of a function returning the `null` type holds that one
      // value too, so it reads null before its call has run.
      if (s.kind === "const" && !s.ty && this.callsNullFn(s.e, e)) return null;
      throw new Trap(`'${name}' is read before its declaration`);
    }
    return undefined;
  }

  hoist(body: Stmt[], env: Env) {
    if (!t25Done.has(body) && body.some((s) => s.k === "let" && !s.ty)) {
      const r = this.t25Resolver(env);
      const got = useJoin(body, r);
      for (const s of body) if (s.k === "let") { const k = got.get(s); if (k) t25Ty.set(s, k); else t25Ty.delete(s); }
      // A body whose answer read a hole argument's run-time type is read again at the next call.
      if (!r.dynamic) { t25Done.add(body); t25Stats.cached++; } else t25Stats.dynamic++;
    }
    for (const s of body) if (s.k === "let") env.pending.set(s.name, s);
    for (const s of body) {
      if (s.k === "type") env.types.set(s.name, { params: s.params, ty: s.ty, nominal: s.nominal });
      // A block-local function is in scope throughout its block, above its declaration too.
      if (s.k === "fn") this.declareFn(s.fn, env, false);
      if (s.k === "import") this.importStd(s, env);
    }
  }

  declareFn(d: Extract<Stmt, { k: "fn" }>["fn"], env: Env, pending: boolean) {
    const prev = env.fns.get(d.name) ?? [];
    prev.push(new Fn(d, env));
    env.fns.set(d.name, prev);
    if (pending) env.pendingFns.add(d.name);
  }

  importStd(s: Extract<Stmt, { k: "import" }>, env: Env) {
    if (s.from.startsWith(".")) return this.importFile(s, env);
    const lib = STD[s.from];
    for (const n of s.names) {
      // `vl:intrinsics` spells a numeric builtin `__abs__`, which installBuiltins binds bare.
      const bare = /^__(\w+)__$/.exec(n.name)?.[1];
      if (s.from === "vl:intrinsics" && bare && (NUM_HOME.has(bare) || UNSIGNED.has(bare))) {
        env.vars.set(n.as, topEnv(env).vars.get(bare)!);
        continue;
      }
      // A name two modules export overloads by its first parameter (E11.4 O1), which needs both
      // as functions, so a table entry already bound under it is read off its source instead.
      const had = env.vars.get(n.as)?.v, hb = had instanceof Bi ? had : null;
      const fm = hb && stdBiFrom.has(hb) ? this.stdModule(stdBiFrom.get(hb)!) : null;
      if (hb && fm?.fns.has(hb.name)) { env.vars.delete(n.as); env.fns.set(n.as, [...(env.fns.get(n.as) ?? []), ...fm.fns.get(hb.name)!]); }
      const fdOf = s.from === "std:io" ? { stdin: 0, stdout: 1, stderr: 2 }[n.name as "stdin"] : undefined;
      if (fdOf !== undefined) { env.vars.set(n.as, { v: new StreamV(fdOf), ty: null, mut: false }); continue; }
      // std:math re-exports its intrinsics, which installBuiltins binds under the same names.
      if (s.from === "std:math" && n.as === n.name && NUM_HOME.has(n.name)) continue;
      const f = lib?.[n.name];
      if (f && !fm && !env.fns.has(n.as)) { const b = new Bi(n.name, f); stdBiFrom.set(b, s.from); env.vars.set(n.as, { v: b, ty: null, mut: false }); continue; }
      // A std name the table does not hold is read off the module's own source: its meaning is
      // its body, run by the same rules as the program's.
      const m = this.stdModule(s.from);
      if (m) mergeGetters(m, env);
      // A name may be a type and a function at once (`Rng`): the import binds each it is.
      if (!m || !(m.fns.has(n.name) || m.vars.has(n.name) || m.types.has(n.name))) throw new Unsupported(`import ${n.name} from ${s.from}`);
      if (m.fns.has(n.name)) env.fns.set(n.as, [...(env.fns.get(n.as) ?? []), ...m.fns.get(n.name)!]);
      else if (m.vars.has(n.name)) env.vars.set(n.as, m.vars.get(n.name)!);
      if (m.types.has(n.name)) env.types.set(n.as, this.importedTy(m.types.get(n.name)!, m));
    }
  }

  // A sibling module of a multi-file case: its top level runs once per run, in its own scope,
  // before the importer's next statement; its lines are offset as a std module's are.
  fileMods = new Map<string, Env | null>();
  importFile(s: Extract<Stmt, { k: "import" }>, env: Env) {
    const from = env.lookupDir() + "/" + s.from.replace(/^\.\//, "");
    const path = new URL(from.endsWith(".vl") ? from : from + ".vl").pathname;
    let m = this.fileMods.get(path);
    if (m === null) throw new Unsupported("module import cycle");
    if (!m) {
      this.fileMods.set(path, null);
      const src = readFileSync(path, "utf8");
      const off = 1_000_000 * (this.stdMods.size + this.fileMods.size + 8);
      const prog = new Parser(lex(src).map((t) => ({ ...t, line: t.line + off }))).program();
      const ambient = new Env(null);
      installBuiltins(ambient);
      m = new Env(ambient);
      m.dir = "file://" + path.slice(0, path.lastIndexOf("/"));
      this.execBlock(prog, m);
      this.fileMods.set(path, m);
    }
    mergeGetters(m, env);
    for (const n of s.names) {
      if (!(m.fns.has(n.name) || m.vars.has(n.name) || m.types.has(n.name))) throw new Unsupported(`import ${n.name} from ${s.from}`);
      if (m.fns.has(n.name)) env.fns.set(n.as, [...(env.fns.get(n.as) ?? []), ...m.fns.get(n.name)!]);
      else if (m.vars.has(n.name)) env.vars.set(n.as, m.vars.get(n.name)!);
      if (m.types.has(n.name)) env.types.set(n.as, this.importedTy(m.types.get(n.name)!, m));
    }
  }

  // An imported alias's body names types of its own module, so it is spelled out there; a
  // nominal, generic or recursive one keeps its declaration.
  importedTy(d: TyDef | "param", m: Env): TyDef | "param" {
    if (d === "param") return d;
    const home = tyDefHome.get(d) ?? m;
    const c = d.nominal || d.params.length ? null : this.closeTy(d.ty, m, []);
    const r = c ? { ...d, ty: c } : d;
    tyDefHome.set(r, home);
    return r;
  }

  // A std module's top level, run once per run in its own scope. Its lines are offset past any
  // program's, so the checker facts keyed by a case's line never match a std body.
  stdMods = new Map<string, Env | null>();
  stdModule(from: string): Env | null {
    if (this.stdMods.has(from)) return this.stdMods.get(from)!;
    this.stdMods.set(from, null);
    if (!STD_SOURCE.has(from)) return null;
    let src: string;
    try { src = readFileSync(new URL("../../std/" + from.slice(4) + ".vl", import.meta.url), "utf8"); } catch { return null; }
    const off = 1_000_000 * (this.stdMods.size);
    const prog = new Parser(lex(src).map((t) => ({ ...t, line: t.line + off }))).program();
    const ambient = new Env(null);
    installBuiltins(ambient);
    installMemIntrinsics(ambient);
    const m = new Env(ambient);
    this.execBlock(prog, m);
    this.stdMods.set(from, m);
    return m;
  }

  // S1.1 / E13.1: run the statements; the value is the last expression statement's.
  execBlock(body: Stmt[], env: Env, expLast: Ty | null = null): Val {
    this.hoist(body, env);
    const n = this.scopesOf.get(body) ?? 0;
    if (n < 32 && writesIn(body).length) { this.scopes.push([body, env]); this.scopesOf.set(body, n + 1); }
    let last: Val = VOID;
    for (let i = 0; i < body.length; i++) {
      const s = body[i];
      last = VOID;
      if (s.k === "expr") last = this.eval(s.e, env, i === body.length - 1 ? expLast : null);
      // A loop ending a block is the block's value, as a loop expression is (S6.4).
      else if (i === body.length - 1 && (s.k === "while" || s.k === "forIn" || s.k === "forRange")) {
        brkVals.delete(s.body);
        this.exec(s, env);
        last = brkVals.has(s.body) ? brkVals.get(s.body)! : VOID;
      } else this.exec(s, env);
    }
    return last;
  }

  exec(s: Stmt, env: Env): void {
    this.tick();
    switch (s.k) {
      case "let": {
        // T2.5: an unannotated `let` of an integer-spelled literal takes no float store.
        const intSpelled = s.kind === "let" && !s.ty && !!s.e && treeKind(s.e) === "int";
        // T2.5: a literal `let` is typed by its deliveries and stores (t25.ts).
        const t25 = !s.ty ? t25Ty.get(s) : undefined;
        if (t25) s = { ...s, ty: { k: "name", name: t25, args: [] } };
        if (env.vars.has(s.name) && env.vars.get(s.name)!.v !== undefined) {
          // S3.3 refuses a redeclaration in one scope; a hoisted std import is the one exception.
        }
        let v: Val = null;
        if (s.e) {
          f32Fold = !!s.ty && this.foldsAt(s.e, env) && this.isF32(s.ty, env);
          // A radix-tree `const` computes nothing where it is declared: every read computes the
          // tree at its own width and traps there if it must.
          const lazy = s.kind === "const" && !s.ty && isConstTree(s.e) && treeHas(s.e, "radix") && !treeHas(s.e, "float");
          try { v = this.eval(s.e, env, s.ty); } catch (x) {
            if (!lazy || !(x instanceof Trap)) throw x;
            v = new Lit(0n, null, 32);
          } finally { f32Fold = false; }
          // T2.4: an unannotated literal `const` stays an exact constant; a `let` takes i32/f64.
          if (s.ty) v = this.deliver(this.litSetAtFloat(v, s.e, s.ty, env), s.ty, env, `binding '${s.name}'`);
          else if (v === VOID) throw new TypeFault(`binding '${s.name}' to a void value`);
        } else if (!s.ty) throw new Unsupported("let without type or initialiser");
        const tree = s.kind === "const" && !s.ty && s.e && isConstTree(s.e, env) && (treeHas(s.e, "float", env) || treeHas(s.e, "radix", env)) ? s.e : undefined;
        env.pending.delete(s.name);
        // A binding that holds only a literal adopts its deliveries' record type (T4.5),
        // so it is rebuilt in place; any other record is held.
        if (v instanceof Rec && !(s.e && s.e.k === "obj")) held.add(v);
        if (Array.isArray(v)) boundList.add(v);
        const unset = !s.e && s.kind === "let";
        let letTy = s.ty;
        if (!letTy && s.kind === "let" && s.e) {
          try {
            const st = this.staticTy(s.e, env);
            if (st && !mentionsParam(st, env) && this.resolve(st, env).k === "union") letTy = this.grown(st, env);
          } catch { /* keep unannotated */ }
        }
        env.vars.set(s.name, { v, ty: letTy, mut: s.kind === "let", tree, home: env, init: s.ty || !s.e ? undefined : s.e, intSpelled, unset, modUnset: unset && this.depth === 0, arm: this.noteArm(v, this.entryArm(v, s.e, env, letTy, env), letTy, env) });
        return;
      }
      case "fn": env.pendingFns.delete(s.fn.name); return;
      case "type": case "import": return;
      case "expr": this.eval(s.e, env, null); return;
      case "return": {
        if (!s.e) throw new Ret(VOID);
        const rt = this.retTy(env);
        throw new Ret(this.litSetAtFloat(this.eval(s.e, env, rt), s.e, rt, env));
      }
      case "break": throw new Brk(s.label, s.e ? this.eval(s.e, env, null) : undefined);
      case "continue": throw new Cont(s.label);
      case "while": {
        for (;;) {
          this.tick();
          const c = this.eval(s.c, env, null);
          if (typeof c !== "boolean") throw new TypeFault("while-condition " + show(c));
          if (!c) return;
          if (this.loopBody(s.body, env, s.label, null)) return;
        }
      }
      case "forRange": {
        const a = this.asI32(this.eval(s.a, env, null), "range start");
        const b = this.asI32(this.eval(s.b, env, null), "range end");
        const step = s.step ? this.asI32(this.eval(s.step, env, null), "range step") : 1;
        if (step === 0) return; // a step of zero advances nothing, so the body never runs (for-step-expression)
        for (let i = a; step > 0 ? (s.incl ? i <= b : i < b) : (s.incl ? i >= b : i > b);) {
          this.tick();
          const box = { v: i as Val, ty: null, mut: true };
          if (this.loopBody(s.body, env, s.label, [s.v, box])) return;
          i = this.asI32(box.v, "range variable") + step;
          if (i > I32_MAX || i < I32_MIN) return;
        }
        return;
      }
      case "forIn": {
        const xs = this.eval(s.e, env, null);
        if (Array.isArray(xs)) {
          // The loop variable reads at the list's element type, as `xs[i]` does.
          const elem: Expr = { k: "index", e: s.e, i: { k: "int", v: 0n, radix: false } };
          for (let i = 0; i < xs.length; i++) {
            // S5.5: `for x, i in xs` binds the element, then its index, a fresh binding per
            // iteration that a write changes for that iteration only.
            const ix: [string, Box] | null = s.v2 ? [s.v2, { v: i, ty: null, mut: true }] : null;
            if (this.loopBody(s.body, env, s.label, [s.v, { v: num(xs[i]), ty: null, mut: true, init: elem }], ix)) return;
          }
          return;
        }
        if (xs instanceof VMap) {
          // T7.1: deleting while walking behaves like JS `Map`, so the walk is live.
          for (const [k, v] of xs.m.values()) {
            const vars: [string, Box][] = [[s.v, { v: k, ty: null, mut: true }]];
            if (s.v2) vars.push([s.v2, { v, ty: null, mut: true }]);
            if (this.loopBody(s.body, env, s.label, ...vars)) return;
          }
          return;
        }
        if (typeof xs === "string") {
          let i = 0;
          for (const ch of xs) {
            const ix: [string, Box] | null = s.v2 ? [s.v2, { v: i, ty: null, mut: true }] : null;
            if (this.loopBody(s.body, env, s.label, [s.v, { v: ch.codePointAt(0)!, ty: null, mut: true }], ix)) return;
            i += ch.length;
          }
          return;
        }
        if (xs instanceof VSet) {
          // S5.6: a set walks in insertion order, live as a map walk is; a second name is the index.
          let i = 0;
          for (const v of xs.m.values()) {
            const ix: [string, Box] | null = s.v2 ? [s.v2, { v: i++, ty: null, mut: true }] : null;
            if (this.loopBody(s.body, env, s.label, [s.v, { v, ty: null, mut: true }], ix)) return;
          }
          return;
        }
        throw new TypeFault("for-in over " + show(xs));
      }
    }
  }

  // One loop iteration in a fresh scope (S5.8). True when the loop ends.
  loopBody(body: Stmt[], env: Env, label: string | null, ...vars: ([string, Box] | null)[]): boolean {
    const e = new Env(env);
    for (const v of vars) if (v) e.vars.set(v[0], v[1]);
    try {
      this.execBlock(body, e);
    } catch (x) {
      if (x instanceof Brk && (x.label === null || x.label === label)) { if (x.v !== undefined) brkVals.set(body, x.v); return true; }
      if (x instanceof Cont && (x.label === null || x.label === label)) return false;
      throw x;
    }
    return false;
  }

  asI32(v: Val, what: string): number {
    if (v instanceof Lit) v = litTo(v, "i32");
    if (typeof v !== "number") throw new TypeFault(`${what} must be i32, got ${show(v)}`);
    return v;
  }
  asBool(v: Val, what: string): boolean {
    if (typeof v !== "boolean") throw new TypeFault(`${what} must be boolean, got ${show(v)}`);
    return v;
  }

  // The literal member of union `t` (nested or aliased) integer constant `v` is, or null (T3.1); a
  // radix pattern of 32 bits or fewer is read at the member's integer type (T2.3).
  litMemberOf(v: Lit, t: Ty, env: Env): bigint | null {
    const r = this.resolve(t, env);
    if ((r.k !== "union" && r.k !== "lit") || v.i === null) return null;
    const arms = (r.k === "lit" ? [r] : this.unionArms(r, env)).map((a) => this.resolve(a, env));
    // T2.3: a union with an `i32` member and no `i64` one is an `i32` context for a radix pattern.
    const has = (n: string) => arms.some((a) => a.k === "name" && a.name === n);
    const i32Ctx = has("i32") && !has("i64");
    // T2.3: beside both `i32` and `i64`, or with neither and a float member, a radix literal is the
    // value its digits spell.
    const floats = has("f64") || has("f32");
    const valueCtx = (has("i32") && has("i64")) || (!has("i32") && !has("i64") && floats);
    const pat = typeof v.radix === "number" && v.radix > 0 && v.radix <= 32 && !v.derived;
    const own = pat && i32Ctx ? BigInt.asIntN(32, v.i) : v.i;
    for (const x of arms) {
      if (x.k !== "lit" || typeof x.v !== "bigint") continue;
      if (x.v === own) return x.v;
      const narrow = typeof v.radix === "number" && v.radix > 0 && v.radix <= 32 && !v.derived && !i32Ctx && !valueCtx;
      const inI32 = x.v >= BigInt(I32_MIN) && x.v <= BigInt(I32_MAX);
      if (narrow && (inI32 ? BigInt.asIntN(32, v.i) : BigInt.asUintN(32, v.i)) === x.v) return x.v;
    }
    return null;
  }
  // A value whose static type is a set of integer literals, or a join that is i64 only because an
  // integer literal outgrew i32, converts to a float destination when every member is exact there.
  litSetAtFloat(v: Val, src: Expr, t: Ty | null, env: Env): Val {
    if (!t || (typeof v !== "number" && typeof v !== "bigint")) return v;
    let k: string | null = null;
    try {
      const r = this.resolve(t, env);
      const arms = r.k === "union" ? r.arms.map((a) => this.resolve(a, env)) : [r];
      const fl = arms.filter((a) => a.k === "name" && (a.name === "f64" || a.name === "f32"));
      if (fl.length !== 1 || arms.some((a) => a !== fl[0] && a.k !== "null")) return v;
      k = (fl[0] as Extract<Ty, { k: "name" }>).name;
    } catch { return v; }
    const exact = (x: bigint) => k === "f64" ? Number(x) === Number(x) && BigInt(Number(x)) === x : BigInt(Math.fround(Number(x))) === x;
    const members = this.intLitMembers(src, env);
    if (!members || !members.every(exact)) return v;
    return k === "f64" ? new Flt(Number(v), 64) : new Flt(Math.fround(Number(v)), 32);
  }
  // The integer literals `e`'s static type is a set of, with the integer values a join's typed
  // arms may take standing for `null`; null when `e` is neither.
  intLitMembers(e: Expr, env: Env): bigint[] | null {
    let st: Ty | null = null;
    try { st = this.staticTy(e, env); } catch { st = null; }
    if (st && !mentionsParam(st, env)) {
      try {
        const r = this.resolve(st, env);
        const arms = r.k === "union" ? this.unionArms(r, env).map((a) => this.resolve(a, env)) : [r];
        const ints = arms.filter((a) => a.k === "lit" && typeof a.v === "bigint").map((a) => (a as { v: bigint }).v);
        if (ints.length && arms.every((a) => a.k === "null" || (a.k === "lit" && typeof a.v === "bigint"))) return ints;
      } catch { /* not a set */ }
    }
    // A join whose i64 comes only from an integer literal outgrowing i32.
    const tails: Expr[] = e.k === "bin" && e.op === "??" ? [e.l, e.r]
      : e.k === "if" ? [e.t, e.f].flatMap((b) => { const x = b && b.length ? b[b.length - 1] : null; return x && x.k === "expr" ? [x.e] : []; })
      : e.k === "match" ? e.arms.flatMap((a) => Array.isArray(a.body) ? [] : [a.body])
      : [];
    if (tails.length < 2) return null;
    const i32 = (x: Expr) => { try { const t = this.staticTy(x, env); const r = t && this.resolve(t, env); return !!r && (r.k === "name" && r.name === "i32" || (r.k === "union" && r.arms.every((a) => { const y = this.resolve(a, env); return y.k === "null" || (y.k === "name" && y.name === "i32"); }))); } catch { return false; } };
    const out: bigint[] = [];
    let typed = false;
    for (const x of tails) {
      if (x.k === "int" && !x.radix) { out.push(x.v); continue; }
      if (x.k === "null") continue;
      const m = this.intLitMembers(x, env);
      if (m) { out.push(...m); continue; }
      if (!i32(x)) return null;
      typed = true;
    }
    if (!typed) return out.length ? out : null;
    return out.some((x) => x > BigInt(I32_MAX) || x < BigInt(I32_MIN)) ? [...out, BigInt(I32_MAX), BigInt(I32_MIN)] : null;
  }
  // Whether `e`'s static type is a set of integer literals with members both inside and outside
  // i32, cached by node when no type parameter decides it.
  mixedWidthSet(e: Expr, env: Env): boolean {
    if (e.k === "int" || e.k === "float") return false;
    const c = mixedSetOf.get(e);
    if (c !== undefined) return c;
    let st: Ty | null = null;
    try { st = this.staticTy(e, env); } catch { st = null; }
    if (st && mentionsParam(st, env)) return false;
    let r = false;
    if (st) {
      try {
        const x = this.resolve(st, env);
        const arms = x.k === "union" ? this.unionArms(x, env).map((a) => this.resolve(a, env)) : [x];
        const ints = arms.filter((a) => a.k === "lit" && typeof a.v === "bigint").map((a) => (a as { v: bigint }).v);
        const in32 = (v: bigint) => v >= BigInt(I32_MIN) && v <= BigInt(I32_MAX);
        r = arms.every((a) => a.k === "lit" && typeof a.v === "bigint") && ints.some(in32) && ints.some((v) => !in32(v));
      } catch { r = false; }
    }
    mixedSetOf.set(e, r);
    return r;
  }
  // The base integer kind of `t` when it is a list of a set of integer literals, else null.
  intSetBase(t: Ty, env: Env): string | null {
    try {
      const x = this.resolve(t, env);
      if (x.k !== "list") return null;
      const el = this.resolve(x.el, env);
      const arms = el.k === "union" ? this.unionArms(el, env).map((a) => this.resolve(a, env)) : [el];
      if (!arms.every((a) => a.k === "lit" && typeof a.v === "bigint")) return null;
      return arms.every((a) => (a as { v: bigint }).v >= BigInt(I32_MIN) && (a as { v: bigint }).v <= BigInt(I32_MAX)) ? "i32" : "i64";
    } catch { return null; }
  }
  // What the T2.5 pass reads through the interpreter: callees, declared types, literal consts.
  t25Resolver(env: Env): T25Resolver & { dynamic: boolean } {
    const numK = (t: Ty): string | null => {
      try {
        const x = this.resolve(t, env);
        const arms = x.k === "union" ? x.arms.map((a) => this.resolve(a, env)) : [x];
        const nums = arms.filter((a) => a.k === "name" && NUMERIC.has(a.name));
        return nums.length === 1 && arms.every((a) => a === nums[0] || a.k === "null") ? (nums[0] as Extract<Ty, { k: "name" }>).name : null;
      } catch { return null; }
    };
    const r = {
      dynamic: false,
      elemKind: (e: Expr): string | null => {
        if (e.k !== "id") return null;
        const b = env.lookup(e.name);
        if (!b || b.ty || !Array.isArray(b.v)) return null;
        r.dynamic = true;
        const t = this.heldTy(b.v);
        return t && t.k === "list" ? numK(t.el) : null;
      },
      paramTy: (call: Extract<Expr, { k: "call" }>, i: number, name: string | null) => {
        if (call.f.k !== "id") return null;
        const box = env.lookup(call.f.name);
        let d: FnDecl | null = null;
        if (!box || !nearerVar(env, call.f.name)) { const fns = env.lookupFns(call.f.name); if (fns && fns.length === 1) d = fns[0].decl; }
        else if (box.v instanceof Fn) d = box.v.decl;
        if (!d || d.tparams.length) return null;
        const p = name ? d.params.find((q) => q.name === name) : d.params[i] ?? (d.params.at(-1)?.rest ? d.params.at(-1) : undefined);
        if (!p?.ty) return null;
        return p.rest && p.ty.k === "list" ? p.ty.el : p.ty;
      },
      kindOf: numK,
      resolve: (t: Ty) => { try { return this.resolve(t, env); } catch { return t; } },
      staticKind: (e: Expr) => {
        try { const k = this.staticKind(e, env); if (k) return k; } catch { /* below */ }
        // A call of an unannotated function whose every `return` is a constant tree is that
        // tree's default type (T2.4).
        if (e.k !== "call" || e.f.k !== "id") return null;
        const fns = env.lookupFns(e.f.name);
        const d = fns && fns.length === 1 ? fns[0].decl : null;
        if (!d || d.ret || d.tparams.length || !Array.isArray(d.body)) return null;
        const rs: Expr[] = [];
        const walk = (ss: Stmt[]): boolean => ss.every((x) => {
          if (x.k === "return") { if (!x.e) return false; rs.push(x.e); return true; }
          if (x.k === "while" || x.k === "forIn" || x.k === "forRange") return walk(x.body);
          if (x.k === "expr" && x.e.k === "if") return walk(x.e.t) && (!x.e.f || walk(x.e.f));
          return true;
        });
        if (!walk(d.body) || !rs.length || !rs.every((r) => isConstTree(r))) return null;
        const ks = new Set(rs.map((x) => { try { const v = this.eval(x, env, null); return v instanceof Lit ? numKind(litDefault(v)) : null; } catch { return null; } }));
        if (ks.has(null)) return null;
        if (ks.size === 1) return [...ks][0];
        return ks.has("i64") && ks.has("i32") && ks.size === 2 ? "i64" : null;
      },
      constLitKind: (n: string): "int" | "float" | null => {
        const b = env.lookup(n);
        if (!b || b.mut) return null;
        const v = b.v;
        return v instanceof Lit ? (v.i !== null ? "int" : "float") : null;
      },
    };
    return r;
  }
  // The numeric type a literal in hole parameter `name` of `d` reaches: the parameter types of the
  // calls it is passed to, resolved through `env` (the call's bindings), following a forwarding
  // hole into its callee. Null unless exactly one type is reached. Cached by (decl, parameter,
  // the function declarations bound to `d`'s hole parameters).
  holeLitKind(d: FnDecl, name: string, env: Env, depth = 0): string | null {
    const fnOf = (x: Expr, at: Env): FnDecl | null => {
      if (x.k === "lambda") return x.fn;
      if (x.k !== "id") return null;
      const b = at.lookup(x.name);
      if (b && b.v instanceof Fn) return b.v.decl;
      if (b) return null;
      const fns = at.lookupFns(x.name);
      return fns && fns.length === 1 ? fns[0].decl : null;
    };
    const holes = d.params.filter((p) => !p.ty);
    const key = name + "|" + holes.map((p) => { const b = env.vars.get(p.name); return b && b.v instanceof Fn ? `${b.v.decl.line}:${b.v.decl.col ?? 0}` : "-"; }).join(",");
    let per = holeKindCache.get(d);
    if (!per) { per = new Map(); holeKindCache.set(d, per); }
    if (per.has(key)) { holeKindStats.hit++; if (per.get(key)) holeKindStats.nonNull++; return per.get(key)!; }
    holeKindStats.miss++;
    const kinds = new Set<string>();
    let open = false;
    const visit = (x: unknown): void => {
      if (!x || typeof x !== "object") return;
      if (Array.isArray(x)) { for (const y of x) visit(y); return; }
      const o = x as Record<string, unknown>;
      if (o.k === "lambda") return;
      if (o.k === "call") {
        const c = o as Extract<Expr, { k: "call" }>;
        const at = c.args.findIndex((a) => a.e.k === "id" && a.e.name === name);
        // A builtin such as `print` takes any value: it constrains nothing.
        const builtin = c.f.k === "id" && env.lookup(c.f.name)?.v instanceof Bi;
        if (at >= 0 && !builtin) {
          const callee = fnOf(c.f, env);
          const a = c.args[at];
          const pos = c.args.slice(0, at).filter((y) => !y.name).length;
          const p = callee ? (a.name ? callee.params.find((q) => q.name === a.name) : callee.params[pos]) : undefined;
          if (!callee || !p || callee.tparams.length) open = true;
          else if (p.ty) {
            try {
              const r = this.resolve(p.ty, env);
              const arms = r.k === "union" ? r.arms.map((t) => this.resolve(t, env)) : [r];
              const nums = arms.filter((t) => t.k === "name" && NUMERIC.has(t.name));
              if (nums.length === 1 && arms.every((t) => t === nums[0] || t.k === "null")) kinds.add((nums[0] as Extract<Ty, { k: "name" }>).name);
              else open = true;
            } catch { open = true; }
          } else if (depth < 4) {
            // A forwarding hole: its callee sees this call's function arguments.
            const inner = new Env(env);
            callee.params.forEach((q, i) => {
              const arg = c.args.filter((y) => !y.name)[i];
              const f = arg ? fnOf(arg.e, env) : null;
              if (f && !q.ty) inner.vars.set(q.name, { v: new Fn(f, env), ty: null, mut: false });
            });
            const k = this.holeLitKind(callee, p.name, inner, depth + 1);
            if (k) kinds.add(k); else open = true;
          } else open = true;
        }
      }
      for (const v of Object.values(o)) visit(v);
    };
    visit(d.body);
    const k = !open && kinds.size === 1 ? [...kinds][0] : null;
    const pfx = name + "|";
    for (const [kk, vv] of per) if (kk.startsWith(pfx) && kk !== key && vv === k) { holeKindStats.sameAsOther++; break; }
    per.set(key, k);
    return k;
  }
  retTy(env: Env): Ty | null {
    for (let e: Env | null = env; e; e = e.parent) { const b = e.vars.get(" ret"); if (b) return (b.v as unknown as { ty: Ty | null }).ty; }
    return null;
  }

  // ── calls ──
  // `viaValue`: a call through a function value, where a rest parameter is one list argument (E11.1).
  callFn(fn: Fn, args: { name: string | null; v: Val | null; e: Expr | null }[], callerEnv: Env | null, _line: number, bind: Map<string, Ty> | null = null, viaValue = false): Val {
    const d = fn.decl;
    const site = this.pendingSite;
    this.pendingSite = null;
    if (++this.depth > 400) throw new Unsupported("recursion depth (oracle)");
    try {
      const env = new Env(fn.env);
      // A type parameter the destination binds is that type in the body.
      for (const p of d.tparams) env.types.set(p, bind?.has(p) ? { params: [], ty: bind.get(p)!, bound: true } : "param");
      // An argument is typed in the caller's scope, where the callee's type parameters are erased.
      const erased = new Map(d.tparams.map((p) => [p, bind?.get(p) ?? ANY]));
      // An argument to a function of another module is built at the parameter type spelled out in
      // the callee's scope, since its names may not exist in the caller's.
      const xmod = !!callerEnv && topEnv(callerEnv) !== topEnv(env);
      const argTy = (t: Ty | null) => {
        const u = t && erased.size ? subst(t, erased) : t;
        if (!u || !xmod) return u;
        // A declared parameter type spells out the same in its module every call.
        if (u !== t) return this.closeTy(u, env, d.tparams);
        const top = topEnv(env);
        let per = closedArg.get(u);
        if (!per) { per = new Map(); closedArg.set(u, per); }
        if (!per.has(top)) per.set(top, this.closeTy(u, env, d.tparams));
        return per.get(top)!;
      };
      env.vars.set(" ret", { v: { ty: d.ret } as unknown as Val, ty: null, mut: false });
      const pos = args.filter((a) => a.name === null);
      const named = new Map(args.filter((a) => a.name !== null).map((a) => [a.name!, a]));
      let pi = 0;
      let argSrc: Expr | null = null;
      const holeLits: [string, Lit][] = [];
      for (const p of d.params) {
        let v: Val;
        if (p.rest && viaValue) {
          const a = pi < pos.length ? pos[pi++] : null;
          if (a && a.e && a.e.k === "spread") throw new Unsupported("spread into a function value");
          // Left out through a value, a rest parameter is the empty list (E11.1).
          const got = !a ? [] : a.e ? this.eval(a.e, callerEnv!, argTy(p.ty)) : a.v;
          v = this.deliver(got, p.ty, env, `argument '${p.name}'`);
        } else if (p.rest) {
          const rest: Val[] = [];
          while (pi < pos.length) {
            const a = pos[pi++];
            if (a.e && a.e.k === "spread") rest.push(...(this.eval(a.e.e, callerEnv!, null) as Val[]));
            else rest.push(a.v !== null || !a.e ? a.v : this.eval(a.e, callerEnv!, p.ty && p.ty.k === "list" ? argTy(p.ty.el) : null));
          }
          v = this.deliver(rest, p.ty, env, `argument '${p.name}'`);
        } else {
          const a = named.get(p.name) ?? (pi < pos.length ? pos[pi++] : null);
          argSrc = a && a.e ? a.e : null;
          if (a) {
            if (a.e && a.e.k === "spread") throw new Unsupported("spread into a non-rest parameter");
            v = a.e ? this.eval(a.e, callerEnv!, argTy(p.ty)) : a.v;
          } else if (p.def && p.def.k === "id" && p.def.name === "__callsite__") {
            if (!site) throw new Unsupported("intrinsic __callsite__");
            const at = p.ty && this.resolve(p.ty, env);
            if (at && at.k === "rec" && at.fields.some((f) => f.name === "arg")) throw new Unsupported("the source text in __callsite__");
            v = new Rec(new Map<string, Val>([["file", site.file], ["line", site.line], ["col", site.col]]));
          } else if (p.def) {
            // E11.3: a bare name is the module's `const`, whatever a scope around the function declares.
            let at = fn.env;
            if (p.def.k === "id") while (at.parent?.parent) at = at.parent;
            v = this.eval(p.def, at, p.ty);
          }
          else if (p.opt) v = null;
          else throw new TypeFault(`missing argument '${p.name}' to ${d.name}`);
          if (!p.ty && v instanceof Lit) holeLits.push([p.name, v]);
          v = this.deliver(a?.e ? this.litSetAtFloat(v, a.e, p.ty, callerEnv!) : v, p.ty, env, `argument '${p.name}' of ${d.name}`);
        }
        // A parameter pinned at a never-null type makes a `??` over it dead.
        let neverNull = false;
        if (argSrc && callerEnv && v !== null) {
          try {
            const st = p.ty && !mentionsParam(p.ty, env) ? p.ty : this.staticTy(argSrc, callerEnv);
            const rt = st && !mentionsParam(st, p.ty ? env : callerEnv) ? this.resolve(st, p.ty ? env : callerEnv) : null;
            neverNull = !!rt && rt.k === "name" && NUMERIC.has(rt.name);
          } catch { neverNull = false; }
        }
        env.vars.set(p.name, { v, ty: p.taken && p.ty ? this.grown(p.ty, env) : p.ty, mut: true, arm: callerEnv ? this.noteArm(v, this.entryArm(v, argSrc, callerEnv, p.ty, env), p.ty, env) : undefined, neverNull });
        argSrc = null;
      }
      if (!viaValue) this.bindBesideEmpty(d, pos, named, bind, env);
      // T8.3: a lambda written in place may leave out parameters at the end.
      const mayLeaveOut = d.name === "<lambda>" && !d.held;
      if (pi < pos.length && !mayLeaveOut) throw new TypeFault(`too many arguments to ${d.name}`);
      // A literal handed to a hole parameter is built at the one parameter type it
      // reaches in the body, through the functions this call binds.
      for (const [name, lit] of holeLits) {
        const k = this.holeLitKind(d, name, env);
        if (!k) continue;
        try { env.vars.get(name)!.v = litTo(lit, k); } catch { /* not exact there: the default */ }
      }
      if (instanceLog.on) this.instFrames.push(this.instKey(d, env, bind));
      let r: Val;
      try {
        // the body's last expression is delivered to the return type, so it is its context
        // A block body returns a value only through `return`; an expression body is its value
        // (E13.1).
        if (Array.isArray(d.body)) {
          this.execBlock(d.body, env, d.ret);
          r = VOID;
        } else {
          r = this.eval(d.body, env, d.ret);
        }
        if (d.ret && d.ret.k === "name" && d.ret.name === "void") r = VOID;
        // spec gap (owner question): S8.1 says every path returns; the compiler lets a body whose
        // return type admits null fall off its end, and the result is null.
        else if (r === VOID && d.ret && this.fits(null, d.ret, env)) r = null;
        // An un-annotated body with a value `return` that falls off its end returns `null`.
        else if (r === VOID && !d.ret && Array.isArray(d.body) && returnsValue(d.body)) r = null;
      } catch (x) {
        if (x instanceof Ret) r = x.v;
        else if (x instanceof NullOut) r = x.v;
        else throw x;
      }
      if (d.ret) {
        if (d.ret.k === "name" && d.ret.name === "void") return VOID;
        if (d.ret.k === "name" && d.ret.name === "never") throw new TypeFault(`never-returning ${d.name} returned`);
        if (!Array.isArray(d.body)) r = this.litSetAtFloat(r, d.body, d.ret, env);
        return this.deliver(r, d.ret, env, `return of ${d.name}`);
      }
      if (r instanceof Rec && Array.isArray(d.body)) {
        const rets: Expr[] = [];
        const walkRets = (ss: Stmt[]) => {
          for (const st of ss) {
            if (st.k === "return" && st.e) rets.push(st.e);
            else if (st.k === "expr" && st.e.k === "if") { walkRets(st.e.t); if (st.e.f) walkRets(st.e.f); }
            else if (st.k === "while" || st.k === "forRange" || st.k === "forIn") walkRets(st.body);
          }
        };
        walkRets(d.body);
        if (rets.length > 1) r = this.joinRecWith(r, rets, env);
      }
      return r instanceof Lit ? litDefault(r) : r;
    } finally {
      if (instanceLog.on && this.instFrames.length && this.instFrames[this.instFrames.length - 1].decl === d) this.instFrames.pop();
      this.depth--;
    }
  }

  // A type parameter no argument's parameter names is bound by the call's destination type;
  // with no destination the call is refused. A generic function passed bare still binds
  // (a later call of the result binds it).
  unboundTyParam(d: FnDecl, args: { name: string | null; e: Expr }[], exp: Ty | null, callee: Expr | null = null) {
    if (!d.tparams.length || (exp && !mentions(exp, "any"))) return;
    if (callee?.k === "id" && callee.targs?.length === d.tparams.length) return;
    const bound = new Set<string>();
    const pos = args.filter((a) => a.name === null);
    let pi = 0;
    for (const p of d.params) {
      const named = args.find((x) => x.name === p.name);
      const got = named ? [named] : p.rest ? pos.slice(pi) : pi < pos.length ? [pos[pi]] : [];
      if (!named) pi = p.rest ? pos.length : pi + got.length;
      if (!p.ty || !got.length) continue;
      for (const t of d.tparams) if (mentions(p.ty, t)) bound.add(t);
    }
    // Otherwise it defaults at the call: only a declared result naming it needs
    // a binding.
    // A parameter whose every occurrence in the result is a list's element, through records and
    // unions, is held open as an empty `[]` is, and its uses decide it, so only
    // another result shape needs a binding.
    const heldOpen = (t: string) => !!d.ret && listOnly(d.ret, t);
    // One such parameter of a function-typed result is held open for the uses of that result;
    // two are refused.
    const fnOpen = d.ret?.k === "fn" ? d.tparams.filter((t) => !bound.has(t) && mentions(d.ret!, t)) : [];
    const fnHeld = (t: string) => fnOpen.length === 1 && fnOpen[0] === t;
    const free = d.tparams.find((t) => !bound.has(t) && !!d.ret && mentions(d.ret, t) && !heldOpen(t) && !fnHeld(t));
    if (free) throw new TypeFault(`cannot infer type parameter \`${free}\` of ${d.name}: no argument binds it and the call has no destination type`);
  }

  callValue(f: Val, args: { name: string | null; e: Expr }[], env: Env, line: number, bind: Map<string, Ty> | null = null): Val {
    if (f instanceof Fn) return this.callFn(f, args.map((a) => ({ name: a.name, v: null, e: a.e })), env, line, bind, true);
    if (f instanceof Bi) return f.call(this.evalArgs(args, env), this);
    throw new TypeFault("call of " + show(f));
  }
  evalArgs(args: { name: string | null; e: Expr }[], env: Env): Val[] {
    const out: Val[] = [];
    for (const a of args) {
      if (a.name) throw new Unsupported("named argument to a builtin");
      if (a.e.k === "spread") out.push(...(this.eval(a.e.e, env, null) as Val[]));
      else out.push(this.eval(a.e, env, null));
    }
    return out;
  }

  // A method declared for the receiver's own named type wins over those that also take its value (M5.1).
  ownMethod(fns: Fn[], recv: Expr, env: Env): Fn | null {
    const st = fns.length > 1 ? this.declTy(recv, env) : null;
    if (!st || st.k !== "name") return null;
    const d = env.lookupTy(st.name);
    if (!d || d === "param" || d.bound) return null;
    return fns.find((f) => { const t = f.decl.params[0]?.ty; return t?.k === "name" && f.env.lookupTy(t.name) === d; }) ?? null;
  }

  // Overloads of one name are told apart by their first parameter (E11.4, O1).
  pickOverload(fns: Fn[], first: Val, env: Env, recv: Expr | null = null): Fn {
    if (fns.length === 1) return fns[0];
    // An operator dispatches on the receiver's declared type: a `new` brand takes only its own
    // operator, and a structural receiver never takes a brand's.
    let st: Ty | null = null;
    try { st = !recv ? null : recv.k === "val" ? frozenTy.get(recv) ?? null : this.declTy(recv, env); } catch { st = null; }
    // A receiver typed by a type parameter dispatches per instance: on the value's brand.
    if (st && st.k === "name") { const d = env.lookupTy(st.name); if (d === "param" || (d && d.bound)) st = null; }
    let brand = st && st.k === "name" && this.nominalTy(st, env) ? st.name : null;
    // An undeclared receiver is the brand it was delivered at, as the checker infers it.
    if (!st && first instanceof Rec && brandOf.has(first)) brand = brandOf.get(first)!;
    // A generic candidate's first parameter is tested with its type parameters erased.
    const firstTy = (f: Fn): Ty | null => {
      const t = f.decl.params[0]?.ty ?? null;
      return t && f.decl.tparams.length ? subst(t, new Map(f.decl.tparams.map((n) => [n, { k: "name", name: "any", args: [] } as Ty]))) : t;
    };
    for (const f of fns) {
      const t = firstTy(f);
      if (!t) continue;
      const pb = t.k === "name" && this.nominalTy(t, f.env) ? t.name : null;
      if (pb !== brand) continue;
      if (this.fits(first, t, f.env)) return f;
    }
    for (const f of fns) {
      const t = firstTy(f);
      if (t && this.fits(first, t, f.env)) return f;
    }
    throw new Unsupported("overload resolution");
  }

  // E17.1: an operator use finds its declaration as a method call does (M5.4): the ones in scope
  // when one takes the receiver, else the ones the module declaring its named type declares.
  opFnsFor(op: string, v: Val, env: Env): Fn[] | null {
    const fs = env.lookupFns(op);
    const takes = (f: Fn) => {
      const t = f.decl.params[0]?.ty;
      return !t || f.decl.tparams.length > 0 || this.fits(v, t, f.env);
    };
    if (fs && fs.some(takes)) return fs;
    return this.typeHomeFns(v, op);
  }

  // ── expressions ──
  eval(e: Expr, env: Env, exp: Ty | null): Val {
    this.tick();
    switch (e.k) {
      case "int": {
        const l = new Lit(e.v, null, e.radix ? (e.v > 0xffffffffn ? 64 : 32) : 0);
        l.wideDec = !e.radix && e.v > BigInt(I32_MAX);
        l.lone = !!e.radix;
        return l;
      }
      case "float": return new Lit(null, e.v, false, parseRat(e.raw));
      case "str": return e.v;
      case "interp": return e.parts.map((p) => typeof p === "string" ? p : this.renderHole(p, this.eval(p, env, null), env)).join("");
      case "bool": return e.v;
      case "null": return null;
      case "id": {
        const b = env.lookup(e.name);
        // T2.5: a `let` slot holding a constant takes its type from later stores; a read
        // until then sees the default. A `const` constant is the exact value (T2.4).
        // A read of a radix tree `const` computes the tree at that read's own width.
        if (b?.tree && b.v instanceof Lit && b.v.radix && !b.v.lone && !f32Fold && !(exp && this.isF32(exp, env))) return this.eval(b.tree, b.home!, exp);
        if (b?.tree && !f32Fold && exp && this.isF32(exp, env)) {
          f32Fold = true;
          try { return this.eval(b.tree, b.home!, null); } finally { f32Fold = false; }
        }
        if (b?.tree && f32Fold) return this.eval(b.tree, b.home!, null);
        if (b?.unset) throw new Trap(`'${e.name}' is read before its assignment`);
        if (b && !nearerVar(env, e.name)) { const fns = env.lookupFns(e.name); if (fns && fns.length === 1) return fns[0]; }
        if (b) return b.mut && b.v instanceof Lit ? litDefault(b.v) : b.v instanceof Lit ? constRead(b.v) : b.v;
        const fns = env.lookupFns(e.name);
        if (fns) { if (fns.length > 1) throw new Unsupported("overloaded function as a value"); return fns[0]; }
        if (e.name.startsWith("__")) throw new Unsupported("intrinsic " + e.name);
        const early = this.earlyRead(e.name, env);
        if (early !== undefined) return early;
        throw new TypeFault(`undeclared '${e.name}' at line ${e.line}`);
      }
      case "list": {
        const r = exp ? this.resolve(exp, env) : null;
        // At a union with one list arm, the literal is built at that arm's element.
        let la: Ty[] = [];
        if (r && r.k === "union" && !mentionsParam(r, env)) { try { la = this.unionArms(r, env).filter((a) => a.k === "list"); } catch { /* none */ } }
        const el = r && r.k === "list" ? r.el : la.length === 1 ? (la[0] as Extract<Ty, { k: "list" }>).el : null;
        // `[...a, ...b]` with no context is `a + b`.
        if (!el && e.items.length === 2 && e.items.every((x) => x.k === "spread")) {
          const [xa, xb] = e.items.map((x) => this.eval((x as Extract<Expr, { k: "spread" }>).e, env, null));
          if (Array.isArray(xa) && Array.isArray(xb)) return this.settleLits(this.concatLists(xa, xb), true);
        }
        const out: Val[] = [];
        // T3.6: a literal element beside a typed number takes that number at a union element type,
        // unless the union holds the literal itself (T3.1); an all-literal list keeps each its own.
        const elU = el ? this.resolve(el, env) : null;
        // The list's own element join is that number only when every typed element has one type.
        let typedK: string | null = null;
        // At one number a float join's number is built first, then converted (T3.6).
        const elOne = elU && elU.k === "name" && NUMERIC.has(elU.name) ? elU.name : null;
        if (elU && (elU.k === "union" || elOne)) {
          const ks = new Set<string>();
          let wide = false;
          for (const it of e.items) {
            if (it.k === "spread") continue;
            if (isConstTree(it)) {
              // Beside a literal `i32` does not hold the join is no `i32` (T3.6).
              const d = this.eval(it, env, null);
              if (d instanceof Lit && d.i !== null && !d.radix && numKind(litDefault(d)) === "i64") wide = true;
              continue;
            }
            try { const st = this.staticTy(it, env); const k = st ? this.resolve(st, env) : null; ks.add(k && k.k === "name" && NUMERIC.has(k.name) ? k.name : this.staticKind(it, env) ?? "?"); } catch { ks.add("?"); }
          }
          if (wide && ks.size) ks.add("i64");
          if (ks.size === 1 && !ks.has("?")) typedK = [...ks][0];
          if (elOne && (typedK === elOne || (typedK !== "f32" && typedK !== "f64"))) typedK = null;
        }
        for (const it of e.items) {
          if (it.k === "spread") {
            // A spread generic call delivers at the list being built.
            const xs = this.eval(it.e, env, el && it.e.k === "call" ? { k: "list", el } : null);
            if (!Array.isArray(xs)) throw new TypeFault("spread of " + show(xs));
            // A spread source is a typed list: its elements are values of its element type, not
            // constants a join adopts (E15.2).
            out.push(...xs.map((x) => x instanceof Lit && !el ? litDefault(x) : x));
          } else {
            // A place with several number types reads a radix element by itself (T2.3).
            if (el && isConstTree(it) && treeHas(it, "radix") && this.severalAt(el, env)) { out.push(this.convert(this.eval(it, env, el), el, env)); continue; }
            // A radix tree computes at the typed elements' one integer type (T2.3).
            const intK = (typedK === "i32" || typedK === "i64") && isConstTree(it) && treeHas(it, "radix") ? typedK : null;
            let v = this.litSetAtFloat(this.eval(it, env, intK ? { k: "name", name: intK, args: [] } : el), it, el, env);
            // A float literal takes the join's number too (T3.6): `[0.1, x32()]` lands 0.1 at f32.
            if (typedK && v instanceof Lit && (v.i !== null || v.f !== null) && elU && this.litMemberOf(v, elU, env) === null) { try { v = litTo(v, typedK); } catch { /* keeps its own */ } }
            out.push(el ? this.convert(v, el, env) : v);
          }
        }
        // T3.1: at a union with several list arms, the literal lands in the one its elements select.
        const arm = !el && la.length > 1 ? this.listArmFor(la as Extract<Ty, { k: "list" }>[], out, env) : null;
        if (arm) for (let i = 0; i < out.length; i++) out[i] = this.convert(out[i], arm.el, env);
        // E15.2: no context, the elements join; a constant takes the join's numeric type.
        const lv = this.settleLits(out, e.items.some((x) => x.k === "spread"));
        // T3.1: a constant delivered onto its literal member stays there; the join does not settle it.
        if (el && Array.isArray(lv) && lv !== out) out.forEach((x, i) => { if (x instanceof Lit && this.litMemberOf(x, el, env) !== null) lv[i] = x; });
        if (e.items.length === 0 && Array.isArray(lv)) siteOf.set(lv, e);
        if (Array.isArray(lv)) this.instSite("list", e.line, e.col, lv);
        // A literal with no context whose elements share one width is that width's list, even
        // once emptied (`const w = [1]; w.pop()` stays an `i32[]`).
        if (!el && Array.isArray(lv) && lv.length) {
          const ks = new Set(lv.map((x) => x instanceof Lit ? numKind(litDefault(x)) : numKind(x)));
          const k = ks.size === 1 ? [...ks][0] : null;
          if (k) literalBuilt.set(lv, { k: "list", el: { k: "name", name: k, args: [] } });
        }
        return lv;
      }
      case "obj": {
        const r = exp ? this.pickRecArm(exp, e.fields.map((f) => f.name), env, e.fields) : null;
        const m = new Map<string, Val>();
        for (const f of e.fields) {
          const ft = r ? r.fields.find((x) => x.name === f.name)?.ty ?? null : null;
          let v = this.litSetAtFloat(this.eval(f.e, env, ft), f.e, ft, env);
          if (v === VOID) throw new TypeFault("void field value");
          if (ft) v = this.convert(v, ft, env);
          m.set(f.name, v); // a constant field waits for its delivery (T4.5)
        }
        const rec = new Rec(m);
        this.instSite("record", e.line, e.col, rec);
        return rec;
      }
      case "un": {
        const pp = perPathJoin(e);
        if (pp) return this.eval(pp, env, exp);
        const v = this.eval(e.e, env, e.op === "-" || e.op === "~" ? asOperandTy(exp) : exp);
        if (e.op === "!") return !this.asBool(v, "operand of !");
        // E8.8: `x!` is its operand, or traps on `null`.
        if (e.op === "p!") { if (v === null) throw new Trap("! on null"); return v; }
        if (e.op === "-") {
          if (v instanceof Lit && v.i !== null) { const n = new Lit(-v.i, null, v.radix); n.wideDec = e.e.k === "int" ? !v.radix && (-v.i < BigInt(I32_MIN) || -v.i > BigInt(I32_MAX)) : v.wideDec; n.join = v.join; n.longShift = v.longShift; n.w64 = v.w64 === null ? null : -v.w64; n.ex = v.ex === null ? null : -v.ex; n.trap64 = v.trap64; n.negLone = v.lone || v.negLone; return n; } // `-2147483648` is an i32 literal (T2.1), the minus folded in
          if (v instanceof Lit) { const n = new Lit(null, -v.f!, false, v.q ? [-v.q[0], v.q[1]] : null); n.join = v.join; return n; }
          if (v instanceof Flt) return new Flt(-v.v, v.w);
          return arith("-", typeof v === "bigint" ? 0n : 0, v);
        }
        if (e.op === "~") {
          if (v instanceof Lit && v.i !== null && !v.radix) { const n = new Lit(-v.i - 1n, null, false); n.join = v.join; n.derived = true; n.wideDec = v.wideDec; n.longShift = v.longShift; return n; }
          // a radix constant's `~` keeps the pattern exact, so its use's width reads it (ruling A)
          if (v instanceof Lit && v.i !== null) {
            const n = new Lit(~v.i, null, v.radix);
            n.join = v.join; n.derived = true; n.wideDec = v.wideDec; n.longShift = v.longShift; n.trap64 = v.trap64;
            if (v.w64 !== null) n.w64 = ~v.w64;
            if (v.ex !== null) n.ex = ~v.ex;
            return n;
          }
          if (typeof v === "number") return ~v;
          if (typeof v === "bigint") return wrap64(~v);
          throw new Unsupported("~ on " + show(v));
        }
        return v;
      }
      case "bin": { const pp = perPathJoin(e); return pp ? this.eval(pp, env, exp) : this.binary(e, env, exp); }
      case "assign": return this.assign(e, env);
      case "incdec": {
        const target = this.freeze(e.target, env);
        const cur = this.eval(target, env, null);
        const nv = arith(e.op === "++" ? "+" : "-", cur, new Lit(1n, null, false));
        this.store(target, nv, env);
        return e.prefix ? nv : cur;
      }
      case "member": {
        // S2.3: an assigned field of a record under construction.
        if (e.e.k === "id") {
          const b = env.lookup(e.e.name);
          if (b?.unset && b.v instanceof Rec && this.consFields(b, env)) {
            const fv = b.v.f.get(e.name);
            if (fv === undefined) throw new Trap(`'${e.e.name}.${e.name}' is read before its assignment`);
            return fv;
          }
        }
        if (activePlaces > 0) { const pk = placeKey(e); const pv = pk === null ? undefined : env.lookupPlace(pk); if (pv !== undefined) return pv; }
        const o = activePlaces > 0 ? this.placeRead(e.e, env) : this.eval(e.e, env, null);
        // One `?.` guards the whole chain to its right: `o?.y.z` is null when `o` is.
        if (o === null && (e.opt || optBelow(e.e))) return null;
        // E11.5: a getter declared for the receiver is read as `v.x`; a record's own field wins.
        if (!(o instanceof Rec && o.f.has(e.name))) {
          const g = env.lookupFns("get " + e.name);
          if (g) return this.callFn(this.pickOverload(g, o, env), [{ name: null, v: o, e: null }], env, 0);
        }
        const raw = this.member(o, e.name);
        // A record read through a static type reads its field at that type: a number another
        // handle's delivery stored wider reads back at this handle's member.
        if (typeof raw === "number" || typeof raw === "bigint" || raw instanceof Flt) {
          const ft = this.staticTy(e, env);
          if (ft && !mentionsParam(ft, env)) { try { const c = this.convert(raw, ft, env); if (this.fits(c, ft, env)) return c; } catch { /* the raw value */ } }
        }
        return raw;
      }
      case "index": {
        if (activePlaces > 0) { const pk = placeKey(e); const pv = pk === null ? undefined : env.lookupPlace(pk); if (pv !== undefined) return pv; }
        const o = activePlaces > 0 ? this.placeRead(e.e, env) : this.eval(e.e, env, null);
        // An index off a guarded chain is skipped with it, its subscript unevaluated (T5.2a).
        if (o === null && optBelow(e.e)) return null;
        // A record carrying a `"[]"` field is indexed by calling it.
        if (o instanceof Rec && o.f.get("[]") instanceof Fn) return this.callValue(o.f.get("[]")!, [{ name: null, e: e.i }], env, 0);
        // A list, string or map index never consults a declared `"[]"`.
        const opFns = builtinIndexable(o) ? null : this.opFnsFor("[]", o, env);
        if (opFns) return this.callFn(this.pickOverload(opFns, o, env, e.e), [{ name: null, v: o, e: null }, { name: null, v: null, e: e.i }], env, 0);
        if (o instanceof VMap) {
          const k = this.eval(e.i, env, null);
          return num(o.m.get(this.keyIn(o, k))?.[1] ?? null);
        }
        const i = this.asI32(this.eval(e.i, env, null), "index");
        if (Array.isArray(o)) {
          if (i < 0 || i >= o.length) throw new Trap(`index ${i} out of range for length ${o.length}`);
          // A read through a `readonly` list view converts the element to the view's type.
          const ro = this.roListTyOf(e.e, env);
          if (ro) return this.convert(num(o[i]), ro.el, env);
          return num(o[i]);
        }
        if (typeof o === "string") {
          const b = bytes(o);
          if (i < 0 || i >= b.length) throw new Trap(`string index ${i} out of range`);
          return b[i];
        }
        throw new TypeFault("index into " + show(o));
      }
      case "call": {
        const r = this.call(e, env, exp);
        if ((r instanceof VMap || r instanceof VSet) && e.args.length === 0 && e.f.k === "id" && (e.f.name === "Map" || e.f.name === "IdentityMap" || isSetName(e.f.name)) && !siteOf.has(r)) siteOf.set(r, e);
        if (r instanceof VMap || r instanceof VSet) this.instSite(e.f.k === "id" && isSetName(e.f.name) ? "set" : "map", e.line, undefined, r as object);
        return r;
      }
      case "as": return this.cast(e, env);
      case "is": {
        const targ = this.typeSubject(e.e, env);
        if (targ) return this.typeFits(targ, e.ty, env) !== !!e.neg;
        // T2.4: an `is` gives its operand no type context, so an exact constant reads at its default.
        const v0 = this.eval(e.e, env, null);
        const v = v0 instanceof Lit ? litDefault(v0) : v0;
        deepCopies.delete(e);
        let r = this.isArm(v, e.e, e.ty, env);
        // Deep `is` over a `Json` value: a runtime shape walk.
        if (!r && this.jsonSubject(e.e, env) && !this.isOwnArm(e.e, e.ty, env)) {
          const w = this.deepWalk(v, e.ty, env, 0);
          if (w.ok) { r = true; deepCopies.set(e, { v: w.v }); }
        }
        // Inside `is K[]` over a list arm stored apart from `K[]` (a `u8[]`, `i64[]` or `f64[]`),
        // each element reads as a `K`, converted from the arm's element (case pin
        // arrays/is-list-arm-for-at-numeric-literal-set).
        if (r && Array.isArray(v) && v.some((x) => typeof x !== "number" || x !== (x | 0))) {
          const k = this.intSetBase(e.ty, env);
          const int = (x: Val): bigint | null => {
            const n = x instanceof Lit ? litDefault(x) : x;
            if (typeof n === "number") return BigInt(n);
            if (typeof n === "bigint") return n;
            return n instanceof Flt && Number.isInteger(n.v) ? BigInt(n.v) : null;
          };
          const xs = v.map(int);
          if (k && xs.every((x) => x !== null)) deepCopies.set(e, { v: xs.map((x) => k === "i32" ? Number(x) : x!), conv: true });
        }
        return e.neg ? !r : r;
      }
      case "lambda": {
        const f = new Fn(e.fn, env);
        if (!capturesLocal(e.fn, env)) { const one = lambdaOne.get(e.fn); if (one) fnOrigin.set(f, one); else lambdaOne.set(e.fn, f); }
        this.instSite("lambda", e.fn.line, e.fn.col, f); return f; }
      case "if": {
        exp = joinExp(e, exp);
        const fold = f32Fold;
        f32Fold = false; // the condition is no part of the constant
        let c: boolean;
        try { c = this.asBool(this.eval(e.c, env, null), "if-condition"); } finally { f32Fold = fold; }
        // E9.1 does not list `if`, so with no context its value is typed, not a constant.
        // An else-less `if` in value position is `T | null`: a false condition yields `null`.
        const other = c ? e.f : e.t;
        const ok = other && other.length ? other[other.length - 1] : null;
        const taken = c ? e.t : e.f, tk = taken && taken.length ? taken[taken.length - 1] : null;
        // A matched deep `is` rebinds its
        // subject, in the then-branch only, to the copy the walk built.
        // Each `is` the condition's `&&` chain holds rebinds, as a lone `is` does.
        let armEnv = env;
        const conj = (x: Expr): Extract<Expr, { k: "is" }>[] =>
          x.k === "bin" && x.op === "&&" ? [...conj(x.l), ...conj(x.r)] : x.k === "is" && !x.neg ? [x] : [];
        let placed = false;
        for (const ic of c ? conj(e.c) : []) {
          const dc = deepCopies.get(ic);
          // A converted read copy stands in only while the branch writes nothing through the
          // subject, which stores through the arm the box holds (arrays/is-list-arm-write-in-each-position).
          if (!dc || (dc.conv && writesThrough(e.t, ic.e))) continue;
          if (armEnv === env) armEnv = new Env(env);
          if (ic.e.k === "id") armEnv.vars.set(ic.e.name, { v: dc.v, ty: ic.ty, mut: true });
          else { const pk = placeKey(ic.e); if (pk) { armEnv.places.set(pk, dc.v); placed = true; } }
        }
        if (placed) activePlaces++;
        let v: Val;
        // A join that is this one's arm value is a join of its own, delivered as its twin.
        if (tk?.k === "expr" && (tk.e.k === "if" || tk.e.k === "match")) nestedJoins.add(tk.e);
        const armCtx = this.radixArmCtx(tk, ok, env, exp);
        // A calculation on float constants beside an `f32` arm is worked out in `f32`, through its joins too.
        if (tk?.k === "expr" && ok?.k === "expr" && floatJoinTree(tk.e) && this.staticKind(ok.e, env) === "f32") f32Fold = true;
        try { v = taken ? this.blockValue(taken, armEnv, armCtx) : null; } finally { f32Fold = fold; if (armEnv.places.size) activePlaces -= 1; }
        // An empty list arm the other arm's list typed is built at that type, as an annotation
        // builds it: it is not an unwritten list.
        if (armCtx !== exp && armCtx && Array.isArray(v) && v.length === 0 && tk?.k === "expr" && tk.e.k === "list") {
          try { const r = this.resolve(armCtx, env); if (r.k === "list") builtAt.set(v, { t: r, env }); } catch { /* unwritten */ }
        }
        // A join of a hole function with a function whose parameters are stated is typed by them, and
        // an empty literal handed through the join takes that type, as an empty literal takes its
        // destination's type.
        if (v instanceof Fn && ok?.k === "expr" && v.decl.params.some((p) => !p.ty && !p.rest)) {
          let other: (Ty | null)[] | null = null;
          if (ok.e.k === "lambda") other = ok.e.fn.params.map((p) => p.ty ?? null);
          else {
            try { const t = this.staticTy(ok.e, env); if (t && t.k === "fn" && !mentionsParam(t, env)) other = t.params; } catch { other = null; }
          }
          if (other && other.every((t) => t !== null)) {
            const params = v.decl.params.map((p, i) => !p.ty && !p.rest && i < other!.length ? { ...p, ty: other![i]! } : p);
            const w = new Fn({ ...v.decl, params }, v.env);
            fnOrigin.set(w, fnOrigin.get(v) ?? v);
            v = w;
          }
        }
        return this.litJoin(v, tk, ok, env, exp, nestedJoins.has(e));
      }
      case "block": return this.execBlock(e.body, new Env(env));
      // E13.4: a labelled block's value is its last expression, or a `break @B v` that leaves it.
      case "lblock": {
        try { return this.blockValue(e.body, env, exp); } catch (x) {
          if (x instanceof Brk && x.label === e.label) return x.v === undefined ? null : x.v;
          throw x;
        }
      }
      // S6.4: a loop's value is the `break v` that left it; a loop that ends otherwise is null.
      case "loop": {
        const body = (e.s as { body: Stmt[] }).body;
        brkVals.delete(body);
        this.exec(e.s, env);
        return brkVals.has(body) ? brkVals.get(body)! : null;
      }
      case "match": return this.match(e, env, exp);
      case "spread": throw new Unsupported("spread here");
      case "val": return e.v as Val;
    }
  }

  // The declared type of an expression where a declaration names one, or null. Only the
  // spellings a literal join needs: a binding, a field of one, a call of a declared function.
  // The float member of `l`'s declared number union an integer default no `i64` holds lands on
  // (T3.1, T3.6), or null.
  coalFloatDefault(lit: Lit, l: Expr, env: Env): string | null {
    if (lit.i === null || lit.radix || (lit.i >= I64_MIN && lit.i <= I64_MAX)) return null;
    const t = this.coalTarget(lit, l, env);
    return t === "f64" || t === "f32" ? t : null;
  }
  // The number member of the left of `??` its literal default `lit` lands on, or null.
  coalTarget(lit: Lit, l: Expr, env: Env): string | null {
    let dl: Ty | null = this.declTy(l, env);
    if (!dl) { try { dl = this.staticTy(l, env); } catch { dl = null; } }
    return dl ? this.numTarget(lit, dl, env) : null;
  }
  declTy(e: Expr, env: Env): Ty | null {
    try {
      if (e.k === "id") return env.lookup(e.name)?.ty ?? null;
      if (e.k === "as") return e.mode === "as?" ? { k: "union", arms: [e.ty, { k: "null" }] } : e.ty;
      if (e.k === "bin" && e.op === "??") {
        const a = this.declTy(e.l, env), b = this.declTy(e.r, env);
        return a && b ? { k: "union", arms: [a, b] } : a ?? b;
      }
      if (e.k === "member") {
        const o = this.declTy(e.e, env);
        if (!o) return null;
        const r = this.resolve(o, env);
        const arms = r.k === "union" ? r.arms.map((a) => this.resolve(a, env)) : [r];
        const fs = arms.flatMap((a) => a.k === "rec" ? a.fields.filter((f) => f.name === e.name).map((f) => f.ty) : []);
        return fs.length === 1 ? fs[0] : fs.length ? { k: "union", arms: fs } : null;
      }
      if (e.k === "index") {
        const o = this.declTy(e.e, env);
        const r = o ? this.resolve(o, env) : null;
        if (r && r.k === "list") return r.el;
      }
      if (e.k === "call" && e.f.k === "id" && !env.lookup(e.f.name)) {
        const fns = env.lookupFns(e.f.name);
        if (fns && fns.length === 1 && !fns[0].decl.tparams.length) return fns[0].decl.ret;
      }
    } catch { /* an unresolvable name: no declaration to read */ }
    return null;
  }

  // The numeric type an expression has without running it, where its spelling says, else null.
  staticKind(e: Expr, env: Env): string | null {
    // A `T | null` binding is read where flow has narrowed it to `T` (a join arm under `!= null`).
    const one = (t: Ty | null): string | null => {
      if (!t) return null;
      try {
        let r = this.resolve(t, env);
        if (r.k === "union") {
          const arms = r.arms.map((a) => this.resolve(a, env)).filter((a) => a.k !== "null");
          if (arms.length !== 1) return null;
          r = arms[0];
        }
        return r.k === "name" && NUMERIC.has(r.name) ? r.name : null;
      } catch { return null; }
    };
    switch (e.k) {
      case "as": return one(e.ty);
      case "id": { const b = env.lookup(e.name); return b ? (one(b.ty) ?? (b.v instanceof Lit ? null : numKind(b.v))) : null; }
      case "call":
        // min, max, abs and the rounding functions keep their operand's width (E2.7)
        if (e.f.k === "id" && ["min", "max", "abs", "floor", "ceil", "trunc", "nearest"].includes(e.f.name) && !env.lookupFns(e.f.name)) {
          for (const a of e.args) { const k = this.staticKind(a.e, env); if (k) return k; }
          // Over constants alone the call is still no constant (E9.1): it is typed at the
          // arguments' default, which a literal beside it adopts (T3.6).
          if (!e.args.length || !e.args.every((a) => isConstTree(a.e))) return null;
          const v = e.args.map((a) => this.eval(a.e, env, null));
          if (!v.every((x) => x instanceof Lit)) return null;
          const ls = v as Lit[];
          const ks = ls.map((l, i) => numKind(ls.length === 2 ? pairDefault(l, ls[1 - i]) : litDefault(l))!);
          try { return ks.reduce((a, b) => wider(a, b)); } catch { return null; }
        }
        return one(this.declTy(e, env));
      case "un": return e.op === "-" || e.op === "~" ? this.staticKind(e.e, env) : null;
      case "bin": {
        // A `??` is its left side's non-null type joined with its default: `(x as? i64) ?? -1` is i64.
        if (e.op === "??") {
          const l = this.declTy(e.l, env);
          const arms = l && l.k === "union" ? l.arms.filter((t) => t.k !== "null") : l ? [l] : [];
          const a = arms.length === 1 ? one(arms[0]) : null, b = this.staticKind(e.r, env);
          if (a && b) { try { return wider(a, b); } catch { return null; } }
          return a ?? b;
        }
        // A shift is its left operand's type; a constant left has none of its own here (Q8).
        if (["<<", ">>", ">>>"].includes(e.op)) return isConstTree(e.l) ? null : this.staticKind(e.l, env);
        if (!["+", "-", "*", "/", "~/", "%", "&", "|", "^"].includes(e.op)) return null;
        const a = this.staticKind(e.l, env), b = this.staticKind(e.r, env);
        if (a && b) { try { return wider(a, b); } catch { return null; } }
        // A constant that does not fit its typed i32 peer makes the operator i64
        const k = a ?? b, cst = a ? e.r : e.l;
        if (k === "i32" && isConstTree(cst)) {
          try { const v = this.eval(cst, env, null); if (v instanceof Lit && v.i !== null && !litHolds(v, "i32")) return "i64"; } catch { /* the default */ }
        }
        return k;
      }
      case "if": {
        // a join is its arms' wider kind; a constant arm has none here and takes the other's,
        // unless it is outside i32, which makes the join i64 (4.3)
        const wideConst = (x: Expr): boolean => {
          if (!isConstTree(x)) return false;
          try { const v = this.eval(x, env, null); return v instanceof Lit && v.i !== null && !litHolds(v, "i32"); } catch { return false; }
        };
        const arm = (b: Stmt[] | null) => {
          const t = b && b.length ? b[b.length - 1] : null;
          return t && t.k === "expr" ? this.staticKind(t.e, env) ?? (wideConst(t.e) ? "i64" : null) : null;
        };
        const a = arm(e.t), b = arm(e.f);
        if (a && b) { try { return wider(a, b); } catch { return a; } }
        return a ?? b;
      }
      default: return null;
    }
  }

  // An `if` arm's value, with a lone tail expression evaluated against the context type.
  blockValue(body: Stmt[], env: Env, exp: Ty | null): Val {
    const e = new Env(env);
    if (body.length === 1 && body[0].k === "expr") { this.hoist([], e); return this.eval(body[0].e, e, exp); }
    return this.execBlock(body, e);
  }

  settleLits(xs: Val[], spread = false): Val[] {
    if (!xs.some((x) => x instanceof Lit)) return xs;
    const kinds = new Set(xs.filter((x) => !(x instanceof Lit)).map(numKind).filter((k) => k));
    // T3.6: a literal element beside one typed member adopts it when it fits. With
    // several members it keeps its default type, absorbed into a member that type widens into
    // (T2.6); the ruling names one typed value, so that half follows today's compiler.
    const fit = (l: Lit) => {
      // Beside both integers a radix element is the value its digits spell (T2.3).
      if (l.radix && kinds.has("i32") && kinds.has("i64")) return litDefault(radixDecimal(l));
      const k = kinds.size === 1 ? [...kinds][0]! : null;
      if (k && joinFits(l, k)) { try { return litTo(l, k); } catch { /* falls to the default */ } }
      // Beside a float that does not hold it a radix element is the value its digits spell, as in decimal (T3.6).
      const d = litDefault(l.radix && (k === "f32" || k === "f64") ? radixDecimal(l, false) : l), dk = numKind(d)!;
      if (kinds.has(dk)) return d;
      const into = WIDENS[dk]?.find((w) => kinds.has(w));
      return into ? toKind(d, into) : d;
    };
    if (kinds.size) {
      const ys = xs.map((x) => x instanceof Lit ? fit(x) : x);
      // T3.6: a literal that cannot take the one runtime type widens the join, and that member with it.
      const k = kinds.size === 1 ? [...kinds][0]! : null;
      const up = k ? ys.map((y, i) => xs[i] instanceof Lit ? numKind(y) : null).find((dk) => dk && dk !== k && WIDENS[k]?.includes(dk)) : null;
      return up ? ys.map((y, i) => xs[i] instanceof Lit ? y : toKind(y, up)) : ys;
    }
    // All constants: each waits for its delivery, a read sees its default; an integer constant
    // beside a float one is a float constant, as the join `if c { 2.5 } else { 5 }` is f64 (T3.6).
    if (spread || !xs.every((x) => x instanceof Lit)) return xs;
    const lits = xs as Lit[];
    if (lits.some((l) => l.f !== null) && lits.some((l) => l.i !== null && !l.radix)) {
      return lits.map((l) => l.i !== null && !l.radix ? new Lit(null, Number(l.i), false, [l.i, 1n]) : l);
    }
    // Beside an `i64` constant a radix element of 32 bits is one too (T3.6).
    if (lits.some((l) => l.i !== null && numKind(litDefault(l)) === "i64")) {
      return lits.map((l) => { if (l.radix !== 32 || l.wideDec) return l; const w = asJoin(l); w.join = l.join; w.wideDec = true; return w; });
    }
    return xs;
  }

  pickRecArm(t: Ty, names: string[], env: Env, fields: { name: string; e: Expr }[] = []): Extract<Ty, { k: "rec" }> | null {
    const r = this.resolve(t, env);
    if (r.k === "rec") return r;
    if (r.k !== "union") return null;
    let recs = r.arms.map((a) => this.resolve(a, env)).filter((a) => a.k === "rec") as Extract<Ty, { k: "rec" }>[];
    // A literal field the literal spells picks the arm whose literal type it is: the tag.
    const tagged = recs.filter((a) => a.fields.every((f) => f.ty.k !== "lit" || this.tagFits(fields.find((x) => x.name === f.name), f.ty, env)));
    if (tagged.length) recs = tagged;
    const exact = recs.filter((a) => a.fields.length === names.length && a.fields.every((f) => names.includes(f.name)));
    // Of arms with the literal's field names, the first whose field types its constant fields fit
    // (`{ v: 2.5 }` at `Box<i32> | Box<f64>` is a `Box<f64>`).
    if (exact.length > 1) {
      const consts = fields.filter((f) => isConstTree(f.e)).map((f) => [f.name, this.eval(f.e, env, null)] as [string, Val]);
      const fit = exact.find((a) => consts.every(([n, v]) => { const ft = a.fields.find((f) => f.name === n)?.ty; try { return !ft || this.fits(v, ft, env); } catch { return true; } }));
      if (fit) return fit;
    }
    if (exact.length >= 1) return exact[0];
    return recs.find((a) => names.every((n) => a.fields.some((f) => f.name === n))) ?? null;
  }

  // Whether a field expression is a constant of literal type `t`; a non-constant one may be.
  tagFits(f: { name: string; e: Expr } | undefined, t: Ty, env: Env): boolean {
    if (!f || !["str", "int", "bool", "float"].includes(f.e.k)) return true;
    try { return this.fits(this.eval(f.e, env, null), t, env); } catch { return true; }
  }

  // A hole over a user type calls its home renderer: the `toString(self: T)` the module that
  // declares `T` holds, found by the hole's declared type, else by the type the value was built
  // at (a union's member). Anything else renders as std's renderer does.
  renderHole(e: Expr, v: Val, env: Env): string {
    let st: Ty | null = null;
    try { st = this.declTy(e, env) ?? this.staticTy(e, env); } catch { st = null; }
    let f = st && st.k === "name" ? this.homeRenderer(st.name, env) : null;
    // A union with no renderer of its own renders by the member the value is.
    if (!f && st) {
      let arms: Ty[] = [];
      try {
        const r = this.resolve(st, env);
        arms = r.k === "union" ? r.arms : [];
      } catch { arms = []; }
      if (arms.length > 1) {
        const arm = arms.find((a) => a.k === "name" && this.isTest(v, a, env, false));
        if (arm && arm.k === "name") f = this.homeRenderer(arm.name, env);
      }
    }
    if (!f && v instanceof Rec) {
      const at = namedAt.get(v);
      if (at) f = this.homeRenderer(at.name, at.env);
    }
    if (!f) return this.render(v);
    const out = this.callFn(f, [{ name: null, v, e: null }], env, 0);
    if (typeof out !== "string") throw new TypeFault("a home renderer returned " + show(out));
    return out;
  }

  // `toString(self: T)` with `self` its one parameter, declared beside type `tn`, or null.
  // Whether the std builtin `name` in scope declares a `self` class disjoint from list or string
  // receiver `recv`, read from the std module that defines it.
  stdBiAside(bi: Bi, recv: Val): boolean {
    const name = bi.name;
    for (const mod of ["std:str", "std:array"]) {
      if (STD[mod]?.[name] !== bi.call) continue;
      const fs = this.stdModule(mod)?.fns.get(name)?.filter((f) => f.decl.params[0]?.name === "self");
      if (fs && fs.length) return !fs.some((f) => selfClassTakes(f.decl, recv));
    }
    return false;
  }

  homeRenderer(tn: string, env: Env): Fn | null {
    for (let e: Env | null = env; e; e = e.parent) {
      const def = e.types.get(tn);
      if (!def) continue;
      if (def === "param") return null;
      const home = tyDefHome.get(def) ?? e;
      // A name for another declared type is that type (T10.1).
      const names = (n: string): boolean => {
        const d = n === tn ? null : home.types.get(n);
        return n === tn || !!d && d !== "param" && !d.nominal && d.ty.k === "name" && d.ty.name !== n && names(d.ty.name);
      };
      const fs = (home.fns.get("toString") ?? []).filter((f) => {
        const p = f.decl.params;
        return p.length === 1 && p[0].name === "self" && f.decl.tparams.length === 0 &&
          p[0].ty?.k === "name" && names(p[0].ty.name);
      });
      return fs.length === 1 ? fs[0] : null;
    }
    return null;
  }

  render(v: Val): string {
    if (v instanceof Lit) v = litDefault(v);
    if (Array.isArray(v) || v instanceof Rec || v instanceof VMap || v instanceof VSet || v instanceof Fn || v instanceof Bi || v === VOID) {
      throw new TypeFault("print of a non-scalar " + show(v));
    }
    return show(v);
  }

  binary(e: Extract<Expr, { k: "bin" }>, env: Env, exp: Ty | null): Val {
    const op = e.op;
    if (op === "&&" || op === "||") {
      const l = this.asBool(this.eval(e.l, env, null), `left of ${op}`);
      if (op === "&&" ? !l : l) return l;
      return this.asBool(this.eval(e.r, env, null), `right of ${op}`);
    }
    if (op === "??") {
      exp = joinExp(e, exp);
      // A `??` over a parameter pinned at a never-null number is that parameter; its
      // default is dead, so it widens nothing.
      if (e.l.k === "id") { const b = env.lookup(e.l.name); if (b?.neverNull && b.v !== null) return this.eval(e.l, env, null); }
      // T3.6: a numeric literal on the right adapts to the left's type; one that cannot (2.5
      // against i32) makes the join the wider type, and a non-null left value widens to it. A
      // destination delivers the left by its own member instead, as the `if` it spells does.
      const litR = isNumLit(e.r);
      if (litR) { const d = this.eval(e.r, env, null) as Lit; refuseWideBesideInt(d, this.coalTarget(d, e.l, env)); }
      const l = this.eval(e.l, env, exp);
      if (l !== null) {
        const k = numKind(l);
        if (!litR || !k) return l;
        if (exp && !(exp.k === "name" && exp.name === "any")) return l;
        const lit = this.eval(e.r, env, null) as Lit;
        if (joinFits(lit, k)) return l;
        // A default that lands on the left's float member leaves the left value as it is (T3.1).
        if (this.coalFloatDefault(lit, e.l, env)) return l;
        const dk = numKind(litDefault(lit))!;
        return WIDENS[dk]?.includes(k) || WIDENS[k]?.includes(dk) ? toKind(l, wider(dk, k)) : l;
      }
      const several = isConstTree(e.r) && treeHas(e.r, "radix") ? this.severalAt(exp, env) ?? this.severalNumbers(e.l, env) : null;
      if (several) return this.atSeveral(e.r, several, env);
      const placed = isConstTree(e.r) ? this.radixAt(this.eval(e.r, env, null), e.r, exp, env) : null;
      if (placed) return placed;
      // Beside a left of one integer type the default takes it before the destination does (T3.6).
      const lk = !litR && isConstTree(e.r) && treeHas(e.r, "radix") ? this.coalIntKind(e.l, env) : null;
      if (lk) {
        const d = this.eval(e.r, env, { k: "name", name: lk, args: [] });
        return d instanceof Lit && d.i !== null && joinFits(d, lk) ? litTo(d, lk) : d;
      }
      if (!litR) return this.eval(e.r, env, exp);
      const lit = this.eval(e.r, env, null) as Lit;
      // T3.1: a default the destination holds as a literal member is delivered there alone (T3.6).
      if (exp && !(exp.k === "name" && exp.name === "any") && this.litMemberOf(lit, exp, env) !== null) return lit;
      const dl = this.declTy(e.l, env);
      const t = dl ? this.numTarget(lit, dl, env) : null;
      if (t && joinFits(lit, t)) { try { return litTo(lit, t); } catch { /* the join widens */ } }
      const ft = this.coalFloatDefault(lit, e.l, env);
      if (ft) return litTo(lit, ft);
      if (!exp && lit.radix && (t === "f32" || t === "f64")) return litDefault(radixDecimal(lit, false));
      return exp ? lit : litDefault(lit);
    }
    // A numeric context flows into both operands of arithmetic (a literal tree adopts it).
    const arithOp = ["+", "-", "*", "/", "~/", "%", "&", "|", "^", "<<", ">>", ">>>"].includes(op);
    exp = asOperandTy(exp);
    // A bitwise operator is integer-only (E6.1), so a float context does not reach its operands;
    // a radix constant tree at an f64 computes at 64 bits instead (ruling 4.2).
    if (exp && ["&", "|", "^", "<<", ">>", ">>>"].includes(op)) {
      try {
        const x = this.resolve(exp, env);
        if (x.k === "name" && (x.name === "f64" || x.name === "f32")) {
          // `>>>` acts at its left operand's width (T2.3, E6.1): 64 bits for a radix left, a
          // join of radix arms included, and a decimal left's own type otherwise.
          const shr = !castOperand && op === ">>>" && constLike(e.l) && isConstTree(e.r);
          const src = shr ? e.l : isConstTree(e) || constShift(e) ? (isConstTree(e) ? e : e.l) : null;
          const radix = !!src && (shr ? valueHasRadix(src) || (isJoinTree(src) && joinHasRadix(src)) : treeHas(src, "radix"));
          // A join is no constant tree, so its 64-bit value is the float's here, as a tree's is.
          if (x.name === "f64" && radix && shr && !isConstTree(src!)) {
            const v = this.binary(e, env, I64_TY);
            if (typeof v === "bigint") return new Flt(intAtFloat(v, Number(v), "f64"), 64);
            return v;
          }
          // A decimal left outside `i32` is `i64` (T2.3), and at an `f64` its exact value is the float's.
          if (x.name === "f64" && shr && !radix) {
            const lv = this.eval(src!, env, null);
            if (lv instanceof Lit && lv.i !== null && !litHolds(lv, "i32")) {
              const v = this.binary(e, env, I64_TY);
              if (typeof v === "bigint") return new Flt(intAtFloat(v, Number(v), "f64"), 64);
              return v;
            }
          }
          if (x.name === "f64" && radix) exp = I64_TY;
          else if (shr && isConstTree(src!)) {
            const lv = this.eval(src!, env, null);
            exp = lv instanceof Lit && lv.i !== null && lv.i < 0n ? (litHolds(lv, "i32") ? I32_TY : I64_TY) : null;
          } else exp = null;
        }
      } catch { exp = null; }
    }
    // E6.2: a constant shift count is non-negative and below the operand's width; 32 to 63 widen
    // a constant left to i64 (Q8), so 64 bounds every left and 32 a typed `i32` one, below.
    const constCount = ["<<", ">>", ">>>"].includes(op) && isConstTree(e.r) ? this.eval(e.r, env, null) : null;
    if (constCount instanceof Lit && constCount.i !== null) {
      if (constCount.i < 0n) throw new TypeFault(`shift count ${constCount.i} is negative`);
      if (constCount.i > 63n) throw new TypeFault(`shift count ${constCount.i} is out of range`);
    }
    // Q8: that count makes a constant-left shift on the left i64, as it makes a constant left.
    if (constCount instanceof Lit && constCount.i !== null && constCount.i > 31n && constShift(e.l)) {
      const lv = this.eval(e.l, env, I64_TY);
      return arith(op, lv, typeof lv === "bigint" ? constCount.i : litDefault(constCount));
    }
    // A shift's result is its left operand's type, and a count never types the left: a constant
    // left takes its destination's width, else its own default (coordinator ruling on Q8).
    if (["<<", ">>", ">>>"].includes(op) && constLike(e.l) && !isConstTree(e.r)) {
      let k: string | null = null;
      if (exp) { try { const x = this.resolve(exp, env); if (x.k === "name" && (x.name === "i32" || x.name === "i64")) k = x.name; } catch { /* none */ } }
      const lv = this.eval(e.l, env, k ? exp : null);
      const rv = this.eval(e.r, env, null);
      // A radix pattern Q8 made 64 bits wide stays i64 under an i32 context.
      const q8Wide = lv instanceof Lit && !!lv.radix && (lv.radix === 64 || lv.wideDec);
      const left = lv instanceof Lit ? (k && !(k === "i32" && q8Wide) ? litTo(lv, k) : litDefault(lv)) : lv;
      // The count is masked to the left's width (E6.2), so it converts to that width's integer.
      const count = typeof left === "bigint" && typeof rv === "number" ? BigInt(rv)
        : typeof left === "number" && typeof rv === "bigint" ? Number(BigInt.asIntN(32, rv)) : rv;
      return arith(op, left, count);
    }
    // A shift of a constant by a run-time count, alone or in a tree of constants, beside a
    // constant outside i32 computes at i64, a radix left read at its pattern there.
    if (arithOp && !exp && !["<<", ">>", ">>>"].includes(op)) {
      // A tree of constants and such shifts, holding at least one shift.
      const radixShift = (x: Expr): boolean => {
        if (x.k === "bin" && ["<<", ">>", ">>>"].includes(x.op)) return constShift(x);
        if (x.k === "un" && (x.op === "-" || x.op === "~")) return radixShift(x.e);
        if (x.k !== "bin" || !["+", "-", "*", "&", "|", "^"].includes(x.op)) return false;
        return (radixShift(x.l) && (isConstTree(x.r) || radixShift(x.r))) || (isConstTree(x.l) && radixShift(x.r));
      };
      const wide = (x: Expr) => { if (!isConstTree(x)) return false; const v = this.eval(x, env, null); return v instanceof Lit && v.i !== null && !litHolds(v, "i32"); };
      const ls = radixShift(e.l) && wide(e.r), rs = radixShift(e.r) && wide(e.l);
      if (ls || rs) {
        const l = this.eval(e.l, env, ls ? I64_TY : null);
        return arith(op, l, this.eval(e.r, env, rs ? I64_TY : null));
      }
    }
    // A radix tree beside a float constant has that f64 as its peer (ruling 4.2).
    if (arithOp && !exp && isConstTree(e.l) && isConstTree(e.r)) {
      const radixL = treeHas(e.l, "radix") && !treeHas(e.l, "float"), radixR = treeHas(e.r, "radix") && !treeHas(e.r, "float");
      if (radixR && treeHas(e.l, "float") && !radixL) return arith(op, this.eval(e.l, env, null), this.eval(e.r, env, F64_TY));
      if (radixL && treeHas(e.r, "float") && !radixR) return arith(op, this.eval(e.l, env, F64_TY), this.eval(e.r, env, null));
    }
    // A constant operand takes its typed peer's type as its context (E9.1: an operator
    // peer adopts the literal tree). A constant has no effects, so its side may run second.
    // A shift of a constant by a variable count takes a peer's type as a constant does (Q8).
    const peerTyped = (x: Expr) => isConstTree(x) || (x.k === "bin" && ["<<", ">>", ">>>"].includes(x.op) && isConstTree(x.l));
    // Under an integer destination, a radix tree or a shifted constant beside a typed integer
    // peer still takes the peer's width when its constant fits it; else the destination's.
    const intExp = exp && (() => { try { const x = this.resolve(exp, env); return x.k === "name" && (x.name === "i32" || x.name === "i64"); } catch { return false; } })();
    const atPeer = (x: Expr, k: string | null): boolean => {
      if (!intExp || (k !== "i32" && k !== "i64")) return false;
      // A join of constant-like arms takes the peer's type as a constant does; its arms decide a
      // widening themselves, and it is evaluated once.
      if (x.k === "if" && constLike(x)) return true;
      const c = x.k === "bin" && ["<<", ">>", ">>>"].includes(x.op) && isConstTree(x.l) ? x.l : isConstTree(x) && treeHas(x, "radix") ? x : null;
      if (!c) return false;
      let v: Val;
      try { v = this.eval(c, env, k === "i64" ? I64_TY : null); } catch (t) { if (t instanceof Trap) return false; throw t; }
      return !(v instanceof Lit) || litHolds(v, k);
    };
    // A constant takes its typed peer's type only if it fits; one that does not fit an
    // `i32` peer is read with no context, and `arith` widens the peer to i64.
    const peerCtx = (x: Expr, kTy: Ty | null): Ty | null => {
      if (!kTy || kTy.k !== "name" || kTy.name !== "i32" || !isConstTree(x)) return kTy;
      const v = this.eval(x, env, null);
      return v instanceof Lit && v.i !== null && !litHolds(v, "i32") ? null : kTy;
    };
    // A comparison of a radix tree with a float constant reads the tree at that f64.
    const cmpOp = ["<", "<=", ">", ">=", "==", "!="].includes(op);
    const cmpConst = cmpOp && isConstTree(e.l) && isConstTree(e.r);
    const lF64 = cmpConst && treeHas(e.l, "radix") && !treeHas(e.l, "float") && treeHas(e.r, "float");
    const rF64 = cmpConst && treeHas(e.r, "radix") && !treeHas(e.r, "float") && treeHas(e.l, "float");
    let l: Val, r: Val;
    const rExp = arithOp && !["<<", ">>", ">>>"].includes(op) ? exp : null;
    // A join of literal trees beside a float is read as at that float destination (T2.3).
    const litJoin = (x: Expr) => arithOp && !["<<", ">>", ">>>"].includes(op) && x.k === "if" && constLike(x);
    const floatTy = (k: string | null): Ty | null => k === "f64" || k === "f32" ? { k: "name", name: k, args: [] } : null;
    const floatConst = (x: Expr) => isConstTree(x) && treeHas(x, "float");
    const atFloat = (x: Expr, fTy: Ty | null): Val => fTy ? this.convert(this.eval(x, env, fTy), fTy, env) : this.eval(x, env, null);
    if (litJoin(e.l) && floatConst(e.r) && !exp) {
      r = this.eval(e.r, env, null);
      l = atFloat(e.l, floatTy(numKind(r instanceof Lit ? litDefault(r) : r)));
    } else if (litJoin(e.r) && !exp && (!peerTyped(e.l) || floatConst(e.l))) {
      l = this.eval(e.l, env, null);
      r = atFloat(e.r, floatTy(numKind(l instanceof Lit ? litDefault(l) : l)));
    } else if (arithOp && peerTyped(e.l) && !peerTyped(e.r) && (!exp || (intExp && !["<<", ">>", ">>>"].includes(op)))) {
      r = this.eval(e.r, env, rExp);
      const k = numKind(r);
      const kTy: Ty | null = k ? { k: "name", name: k, args: [] } : null;
      l = this.eval(e.l, env, !exp ? peerCtx(e.l, kTy) : atPeer(e.l, k) ? kTy : exp);
    } else {
      // A constant shifted by a variable count, or a calculation with a choice, compared with an `i64`, is one too.
      const besideI64 = (x: Expr, o: Expr) => cmpOp && !isConstTree(x) && constLike(x) && this.staticKind(o, env) === "i64" ? I64_TY : null;
      l = lF64 ? this.convert(this.eval(e.l, env, F64_TY), F64_TY, env) : this.eval(e.l, env, arithOp ? exp : besideI64(e.l, e.r));
      const k = numKind(l);
      const kTy: Ty | null = k ? { k: "name", name: k, args: [] } : null;
      const shiftOp = ["<<", ">>", ">>>"].includes(op);
      r = rF64 ? this.convert(this.eval(e.r, env, F64_TY), F64_TY, env) : this.eval(e.r, env, arithOp && !shiftOp && !(l instanceof Lit) && atPeer(e.r, k) ? kTy : rExp ?? (arithOp && !exp && k && peerTyped(e.r) && !shiftOp ? peerCtx(e.r, kTy) : besideI64(e.r, e.l)));
    }
    // Over a set of integer literals spanning i32 and i64, arithmetic computes at i64.
    if (arithOp && typeof l === "number" && this.mixedWidthSet(e.l, env)) l = BigInt(l);
    if (arithOp && typeof r === "number" && this.mixedWidthSet(e.r, env)) r = BigInt(r);
    if (constCount instanceof Lit && constCount.i !== null && constCount.i > 31n && !(l instanceof Lit) && numKind(l) === "i32" && !constShift(e.l) && !this.paramTyped(e.l, env)) {
      throw new TypeFault(`shift count ${constCount.i} is out of range for an i32 operand`);
    }
    // E9.1: a float constant tree that adopts an `f32` peer folds in f32 arithmetic, whatever
    // destination is outside the operator. A tree is pure, so it is evaluated again.
    if ((arithOp || ["<", "<=", ">", ">=", "==", "!="].includes(op)) && !["<<", ">>", ">>>"].includes(op) && !f32Fold) {
      const atF32 = (te: Expr, v: Val, peer: Val): Val => {
        // 4.3: a float tree over a literal join adopts the `f32` peer as the join alone does.
        const joinTree = v instanceof Lit && v.f !== null && v.join && v.derived && numKind(peer) === "f32";
        if (joinTree) { /* folds below */ }
        else if (v instanceof Lit && v.f !== null && v.arm && numKind(peer) === "f32") te = v.arm;
        // A tree over a literal join is a literal whatever context typed its value, so it folds too.
        else if (numKind(peer) !== "f32") return v;
        else if (!(v instanceof Lit && v.f !== null && this.foldsAt(te, env)) &&
          !(v instanceof Flt && v.w === 64 && te.k === "bin" && !isConstTree(te) && isJoinTree(te))) return v;
        f32Fold = true;
        try { return this.eval(te, env, null); } finally { f32Fold = false; }
      };
      l = atF32(e.l, l, r);
      r = atF32(e.r, r, l);
    }
    // A record carrying an operator field (`{ "+": (o: f32) => … }`) applies it to the right operand.
    if (l instanceof Rec && l.f.get(op) instanceof Fn) return this.callFn(l.f.get(op) as Fn, [{ name: null, v: null, e: e.r }], env, 0);
    // An operator function (`function "+"(self: V, other: V)`) applies to its own types.
    const opFns = this.opFnsFor(op, l, env);
    if (opFns && !(l instanceof Lit) && numKind(l) === null && typeof l !== "string" && typeof l !== "boolean" && l !== null) {
      const f = this.pickOverload(opFns, l, env);
      return this.callFn(f, [{ name: null, v: l, e: null }, { name: null, v: r, e: null }], env, 0);
    }
    switch (op) {
      // A15: referential identity on reference values.
      case "===": return sameRef(l, r);
      case "!==": return !sameRef(l, r);
      case "==": return this.linked(l, r, e.l, e.r, env) || equal(this.litAtUnion(l, e.r, env), this.litAtUnion(r, e.l, env));
      case "!=": return !this.linked(l, r, e.l, e.r, env) && !equal(this.litAtUnion(l, e.r, env), this.litAtUnion(r, e.l, env));
      case "<": case "<=": case ">": case ">=": return compare(op, l, r);
      case "+":
        if (typeof l === "string" && typeof r === "string") return l + r;
        if (Array.isArray(l) && Array.isArray(r)) return this.concatLists(l, r);
    }
    let expK: string | null = null;
    if (exp) { try { const x = this.resolve(exp, env); if (x.k === "name" && NUMERIC.has(x.name)) expK = x.name; } catch { /* no destination */ } }
    if (l instanceof Lit && r instanceof Lit && exp) {
      // `>>>` of a negative constant needs a width: the destination's, when it is i64.
      if (op === ">>>" && l.i !== null && l.i < 0n && !l.radix && expK === "i64") return arith(">>>", litTo(l, "i64"), litDefault(r));
      // E9.1: the exact constant is computed first and typed at its use.
      if (l.join || r.join) return arith(op, l, r, expK);
      return litArith(op, l, r, expK ?? (this.isF32(exp, env) ? "f32" : null));
    }
    return arith(op, l, r, expK);
  }

  // T2.5: a float stored into an integer-spelled `let` is refused, whatever its width.
  intSpelledStore(target: Expr, v: Val, env: Env): void {
    if (target.k !== "id") return;
    const b = env.lookup(target.name);
    if (b?.intSpelled && (v instanceof Flt || (v instanceof Lit && v.i === null))) {
      throw new TypeFault(`cannot store a float into the integer-spelled binding '${target.name}'`);
    }
  }

  assign(e: Extract<Expr, { k: "assign" }>, env: Env): Val {
    let v: Val;
    if (e.op === "=") {
      // E10.1: the place's own operands (object, index) are evaluated before the value
      const target = this.freeze(e.target, env);
      // A list stored into a `readonly` list binding is a live view of it, read at the binding's
      // element type, and the assignment yields its right side.
      const roBox = target.k === "id" ? env.lookup(target.name) : null;
      const roTy = roBox?.ty?.k === "list" && roBox.ty.ro ? roBox.ty : null;
      if (roTy && roBox && roBox.mut && e.e.k !== "list") {
        const src = this.eval(e.e, env, null);
        if (Array.isArray(src)) {
          roBox.v = src;
          return src;
        }
        this.store(target, src, env);
        return src;
      }
      v = this.eval(e.e, env, this.targetTy(target, env));
      this.intSpelledStore(target, v, env);
      this.store(target, v, env);
      if (e.target.k === "id") {
        const b = env.lookup(e.target.name);
        if (b) b.arm = this.noteArm(v, this.entryArm(v, e.e, env, b.ty, env), b.ty, env);
      }
      return v;
    } else {
      // E7.2: a compound assignment evaluates its target's object and index once.
      const target = this.freeze(e.target, env);
      const cur = this.eval(target, env, null);
      // E9.1: a constant tree beside an `f32` target folds in f32 arithmetic, as at run time.
      f32Fold = this.foldsAtJoin(e.e, env) && numKind(cur) === "f32";
      let rhs: Val;
      // T2.3: an integer constant tree beside an `f64` target is read at it, as beside an `f64` operand.
      const atF64 = numKind(cur) === "f64" && isConstTree(e.e) && !treeHas(e.e, "float");
      // `a op= b` is `a = a op b`, so an `i64` place asks its right side for an `i64` too.
      const atI64 = numKind(cur) === "i64" && !isConstTree(e.e) && !SHIFTS.has(e.op.slice(0, -1));
      try { rhs = this.eval(e.e, env, atF64 ? F64_TY : atI64 ? asOperandTy(I64_TY) : null); } finally { f32Fold = false; }
      // Q9: a join's taken float constant arm beside an `f32` target folds there too.
      if (rhs instanceof Lit && rhs.f !== null && rhs.arm && numKind(cur) === "f32") {
        f32Fold = true;
        try { rhs = this.eval(rhs.arm, env, null); } finally { f32Fold = false; }
      }
      const bop = e.op.slice(0, -1);
      // E7.2: `a op= b` is `a = a op b`, so `+=` concatenates strings and lists as `+` does.
      if (bop === "+" && typeof cur === "string" && typeof rhs === "string") v = cur + rhs;
      else if (bop === "+" && Array.isArray(cur) && Array.isArray(rhs)) v = this.concatLists(cur, rhs);
      else v = arith(bop, cur, rhs);
      this.intSpelledStore(target, v, env);
      this.store(target, v, env);
      return v;
    }
  }
  // A generic whose result is its bare type parameter `T`, every argument at a bare `T`
  // a constant tree of the destination's kind (a float tree at a float, an integer one at an
  // integer), takes `T` from a numeric destination, as a literal written there would.
  // A call's type-parameter bindings: the destination's, then explicit type arguments,
  // then each parameter annotation matched against its argument's static type, so an instance
  // types its body at its own arguments (`const q: V[] = []` in `g<P>` is a `P[]`).
  callBind(d: FnDecl, e: Extract<Expr, { k: "call" }>, exp: Ty | null, env: Env): Map<string, Ty> | null {
    const m = new Map(this.dstBindLits(d, e.args, exp, env) ?? []);
    if (!d.tparams.length) return m.size ? m : null;
    const concrete = (t: Ty | null): t is Ty => { try { return !!t && !mentionsParam(t, env) && !mentions(t, "any"); } catch { return false; } };
    const targs = e.f.k === "id" ? e.f.targs : undefined;
    if (targs && targs.length === d.tparams.length) {
      d.tparams.forEach((p, i) => { if (!m.has(p) && concrete(targs[i]) && !d.tparams.some((t) => mentions(targs[i], t))) m.set(p, targs[i]); });
    }
    const pos = e.args.filter((a) => a.name === null);
    let pi = 0;
    const fromArgs = new Map<string, Ty>(), clash = new Set<string>();
    // Constants at a bare `T`, joined after the typed arguments beside them.
    const lits: [string, Lit, boolean][] = [];
    for (const p of d.params) {
      const a = e.args.find((x) => x.name === p.name) ?? (p.rest ? null : pos[pi++] ?? null);
      if (!a || !p.ty || a.e.k === "spread") continue;
      // A `T` an argument cannot pin (a constant, `null`, a lambda, an untyped value) is left to
      // the checker's join of every argument naming it (T2.5): it stays unbound here.
      const named = d.tparams.filter((t) => mentions(p.ty!, t));
      const open = () => { for (const t of named) clash.add(t); };
      if (this.foldsAt(a.e, env) && p.ty.k === "name" && named.length === 1 && p.ty.name === named[0]) {
        let lv: Val = null;
        try { lv = this.eval(a.e, env, null); } catch { lv = null; }
        if (lv instanceof Lit) { lits.push([named[0], lv, a.e.k === "id"]); continue; }
      }
      if (a.e.k === "null" || isConstTree(a.e)) { open(); continue; }
      // T9.6: a function handed to a function type is judged after the arguments that bind `T`.
      if (p.ty.k === "fn" && (a.e.k === "index" || (a.e.k === "id" && env.lookupFns(a.e.name)?.[0].decl.tparams.length))) continue;
      let st: Ty | null = null;
      try { st = this.staticTy(a.e, env); } catch { st = null; }
      // A name with no static type binds by what it holds: a list built at a type, or one whose
      // elements share one numeric width.
      if (!concrete(st) && a.e.k === "id") st = this.heldTy(env.lookup(a.e.name)?.v);
      // A list literal of constants is its elements' default type's list (`[1]` an `i32[]`).
      if (!concrete(st) && a.e.k === "list" && a.e.items.length && a.e.items.every((x) => x.k !== "spread" && isConstTree(x))) {
        const ks = new Set(a.e.items.map((x) => { try { const v = this.eval(x, env, null); return v instanceof Lit ? numKind(litDefault(v)) : null; } catch { return null; } }));
        const k = ks.size === 1 ? [...ks][0] : null;
        if (k) st = { k: "list", el: { k: "name", name: k, args: [] } };
      }
      // Read in the caller's scope first, so a caller's own bound `V` is not the callee's `V`.
      const closed = concrete(st) ? this.closeTy(st, env, []) : null;
      if (!closed) { open(); continue; }
      st = closed;
      const one = new Map<string, Ty>();
      this.unifyTy(p.ty, st, d.tparams, one, env);
      for (const t of named) if (!one.has(t)) clash.add(t);
      for (const [k, t] of one) {
        const prev = fromArgs.get(k);
        if (prev && this.canonTy(prev, env) !== this.canonTy(t, env)) clash.add(k);
        else fromArgs.set(k, t);
      }
    }
    // A constant beside a typed argument of its own kind adopts that type, and an integer
    // constant the type cannot hold widens an `i32` to `i64`; one of the other
    // kind leaves `T` to the checker's join. A `T` only constants name stays unbound.
    // A `T` only constants name takes their one default type when every one is a `const`'s read
    // (`N(2, x, x)` with `const x = 2.5` is `N<f64, f64>`).
    for (const k of new Set(lits.map(([k]) => k))) {
      if (fromArgs.has(k) || clash.has(k)) continue;
      const ls = lits.filter(([j]) => j === k);
      const ks = new Set(ls.map(([, l]) => numKind(litDefault(l))));
      if (ks.size === 1 && ls.every(([, , id]) => id)) fromArgs.set(k, { k: "name", name: [...ks][0]!, args: [] });
    }
    for (const [k, l] of lits) {
      const t = fromArgs.get(k);
      if (!t) { clash.add(k); continue; }
      let tk: string | null = null;
      try { const x = this.resolve(t, env); if (x.k === "name" && NUMERIC.has(x.name)) tk = x.name; } catch { tk = null; }
      const float = l.i === null;
      // An integer constant adopts a float `T` it is exact at; a float constant never an integer one.
      if (!tk || (float && tk !== "f32" && tk !== "f64")) { clash.add(k); continue; }
      if (!float && (tk === "f32" || tk === "f64")) { const n = tk === "f32" ? Math.fround(Number(l.i)) : Number(l.i); if (BigInt(n) !== l.i) clash.add(k); continue; }
      if (!litHolds(l, tk)) { if (tk === "i32" && litHolds(l, "i64")) fromArgs.set(k, I64_TY); else clash.add(k); }
    }
    // Arguments that disagree leave `T` to the checker's join: it stays unbound here.
    for (const [k, t] of fromArgs) if (!m.has(k) && !clash.has(k)) m.set(k, t);
    // A bound type is read in the callee's scope: names only the caller sees are spelled out.
    for (const [k, t] of m) { const c = this.closeTy(t, env, d.tparams); if (c) m.set(k, c); else m.delete(k); }
    return m.size ? m : null;
  }
  // T6.1a: an empty list literal decides nothing, so a `T` that the call leaves open is the type its
  // constants beside the list default to (`g(1, [])` is `g<i32>`). Read off the arguments' values.
  bindBesideEmpty(d: FnDecl, pos: { e: Expr | null }[], named: Map<string, { e: Expr | null }>, bind: Map<string, Ty> | null, env: Env): void {
    const constant = (e: Expr): boolean => e.k === "str" || isConstTree(e) || (e.k === "bin" && e.op === "??" && constant(e.r));
    const arm = (b: Stmt[] | null): boolean => b?.length === 1 && b[0].k === "expr" && constants(b[0].e);
    const constants = (e: Expr): boolean => e.k === "list" ? e.items.length > 0 && e.items.every(constant) : e.k === "if" && arm(e.t) && arm(e.f);
    const kindOf = (v: Val): string | null => typeof v === "string" ? "string" : numKind(litDefault1(v));
    for (const t of d.tparams) {
      if (bind?.has(t)) continue;
      const kinds = new Set<string | null>();
      const empty: [Val, Ty][] = [];
      let pi = 0;
      for (const p of d.params) {
        const e = (named.get(p.name) ?? (p.rest ? null : pos[pi++]))?.e;
        if (!e || !p.ty || !mentions(p.ty, t)) continue;
        const v = env.vars.get(p.name)!.v, list = p.ty.k === "list";
        const at = p.ty.k === "list" ? p.ty.el : p.ty;
        const bare = at.k === "name" && at.name === t;
        if (bare && list && e.k === "list" && !e.items.length) empty.push([v, p.ty]);
        else if (bare && list && constants(e)) for (const x of v as Val[]) kinds.add(kindOf(x));
        else kinds.add(bare && !list && constant(e) ? kindOf(v) : null);
      }
      const [k] = kinds;
      if (!empty.length || kinds.size !== 1 || !k) continue;
      env.types.set(t, { params: [], ty: { k: "name", name: k, args: [] }, bound: true });
      for (const [v, ty] of empty) if (!builtAt.has(v as object)) builtAt.set(v as object, { t: ty, env });
    }
  }
  // `t` with each name bound in `env` (an alias, or a type parameter the caller binds) replaced by
  // its definition, so it means the same in another scope; null where a name is open there.
  closeTy(t: Ty, env: Env, own: string[], depth = 0): Ty | null {
    if (depth > 12) return null;
    const c = (x: Ty) => this.closeTy(x, env, own, depth + 1);
    switch (t.k) {
      case "name": {
        if (BUILTIN_TY.has(t.name) || isSetName(t.name) && !env.lookupTy(t.name)) {
          const args = t.args.map(c);
          return args.some((a) => !a) ? null : { ...t, args: args as Ty[] };
        }
        if (own.includes(t.name)) return null;
        const def = env.lookupTy(t.name);
        if (!def || def === "param") return null;
        if (def.nominal) return t;
        if (!def.params.length) return c(def.ty);
        const args = t.args.map(c);
        if (args.some((a) => !a)) return null;
        return c(subst(def.ty, new Map(def.params.map((p, i) => [p, (args[i] ?? ANY) as Ty]))));
      }
      case "list": { const el = c(t.el); return el ? { k: "list", el } : null; }
      case "map": { const key = c(t.key), val = c(t.val); return key && val ? { ...t, key, val } : null; }
      case "union": { const arms = t.arms.map(c); return arms.some((a) => !a) ? null : { k: "union", arms: arms as Ty[] }; }
      case "rec": {
        const fs = t.fields.map((f) => ({ ...f, ty: c(f.ty) }));
        return fs.some((f) => !f.ty) ? null : { k: "rec", fields: fs as { name: string; ty: Ty; opt: boolean }[] };
      }
      case "fn": { const ps = t.params.map(c), r = c(t.ret); return r && !ps.some((x) => !x) ? { k: "fn", params: ps as Ty[], ret: r } : null; }
      default: return t;
    }
  }
  // `t` with each type parameter it names replaced by the type a parameter declared bare `T`
  // holds in `env`, or null when one is not known.
  instanceOfParams(t: Ty, env: Env): Ty | null {
    const m = new Map<string, Ty>();
    const want = new Set<string>();
    const walk = (x: Ty): void => {
      if (x.k === "name") { if (env.lookupTy(x.name) === "param") want.add(x.name); x.args.forEach(walk); }
      else if (x.k === "list") walk(x.el);
      else if (x.k === "map") { walk(x.key); walk(x.val); }
      else if (x.k === "union") x.arms.forEach(walk);
      else if (x.k === "rec") x.fields.forEach((f) => walk(f.ty));
      else if (x.k === "fn") { x.params.forEach(walk); walk(x.ret); }
    };
    walk(t);
    for (let e: Env | null = env; e && m.size < want.size; e = e.parent) {
      for (const b of e.vars.values()) {
        if (!b.ty || b.ty.k !== "name" || !want.has(b.ty.name) || m.has(b.ty.name) || b.v === null) continue;
        const v = b.v instanceof Lit ? litDefault(b.v) : b.v;
        const k = numKind(v);
        const ty: Ty | null = k ? { k: "name", name: k, args: [] } : typeof v === "string" ? { k: "name", name: "string", args: [] }
          : typeof v === "boolean" ? { k: "name", name: "boolean", args: [] } : this.heldTy(v);
        if (ty) m.set(b.ty.name, ty);
      }
    }
    return m.size === want.size ? subst(t, m) : null;
  }
  heldTy(v: Val | undefined): Ty | null {
    if (!Array.isArray(v)) return null;
    const b = builtAt.get(v);
    if (b && !mentionsParam(b.t, b.env)) return b.t;
    if (!v.length) return null;
    const ks = new Set(v.map((x) => x instanceof Lit ? numKind(litDefault(x)) : numKind(x)));
    const k = ks.size === 1 ? [...ks][0] : null;
    return k ? { k: "list", el: { k: "name", name: k, args: [] } } : null;
  }
  // Binds each of `ps` that `pat` names at the matching position of `t` (lists, maps, records).
  unifyTy(pat: Ty, t: Ty, ps: string[], m: Map<string, Ty>, env: Env, depth = 0): void {
    if (depth > 8) return;
    if (pat.k === "name" && !pat.args.length && ps.includes(pat.name)) { if (!m.has(pat.name)) m.set(pat.name, t); return; }
    let r: Ty;
    try { r = this.resolve(t, env); } catch { return; }
    if (pat.k === "list" && r.k === "list") return this.unifyTy(pat.el, r.el, ps, m, env, depth + 1);
    if (pat.k === "map" && r.k === "map") { this.unifyTy(pat.key, r.key, ps, m, env, depth + 1); this.unifyTy(pat.val, r.val, ps, m, env, depth + 1); return; }
    // `A | null` at `i32 | null` binds `A` to the arms the pattern does not name itself.
    if (pat.k === "union" && r.k === "union") {
      const open = pat.arms.filter((a) => ps.some((p) => mentions(a, p)));
      const own = pat.arms.filter((a) => !open.includes(a)).map((a) => showTy(a));
      const left = r.arms.filter((a) => !own.includes(showTy(a)));
      if (open.length === 1 && left.length) this.unifyTy(open[0], left.length === 1 ? left[0] : { k: "union", arms: left }, ps, m, env, depth + 1);
      return;
    }
    if (pat.k === "rec" && r.k === "rec") {
      for (const f of pat.fields) { const g = r.fields.find((x) => x.name === f.name); if (g) this.unifyTy(f.ty, g.ty, ps, m, env, depth + 1); }
    }
  }

  dstBindLits(d: FnDecl, args: { name: string | null; e: Expr }[], exp: Ty | null, env: Env): Map<string, Ty> | null {
    if (!exp || !d.ret || !d.tparams.length) return null;
    // The result's `T` is matched against the destination structurally (`T[]` at `f32[]`), and
    // binds to a numeric type, or to one numeric type beside `null`.
    const um = new Map<string, Ty>();
    this.unifyTy(d.ret, exp, d.tparams, um, env);
    if (um.size !== 1) return null;
    const [t, bound] = [...um][0];
    let k: string | null = null;
    try {
      const x = this.resolve(bound, env);
      const arms = x.k === "union" ? x.arms.map((a) => this.resolve(a, env)) : [x];
      const nums = arms.filter((a) => a.k === "name" && NUMERIC.has(a.name));
      if (nums.length === 1 && arms.every((a) => a === nums[0] || a.k === "null")) k = (nums[0] as Extract<Ty, { k: "name" }>).name;
    } catch { return null; }
    if (!k) return null;
    const pos = args.filter((a) => a.name === null);
    let pi = 0, any = false;
    for (const p of d.params) {
      const a = args.find((x) => x.name === p.name) ?? (p.rest ? null : pos[pi++] ?? null);
      if (!p.ty || p.ty.k !== "name" || p.ty.name !== t) {
        if (p.ty && mentions(p.ty, t)) return null;
        continue;
      }
      if (a && a.e.k === "null") continue;
      if (!a || !this.foldsAt(a.e, env)) return null;
      const float = a.e.k === "id" || treeHas(a.e, "float");
      if (float !== (k === "f32" || k === "f64")) return null;
      any = true;
    }
    return any ? new Map([[t, bound]]) : null;
  }
  // Whether `e` is a constant tree, or a read of a `const` holding one, which folds at its use.
  foldsAt(e: Expr, env: Env): boolean {
    return isConstTree(e) || (e.k === "id" && !!env.lookup(e.name)?.tree);
  }
  // `foldsAt`, or a tree over a literal join whose conditions are pure (4.3, Q9).
  foldsAtJoin(e: Expr, env: Env): boolean {
    return this.foldsAt(e, env) || isJoinTree(e);
  }
  // Whether `t`'s one number member is `f32` (`f32`, `f32 | null`, `F | string` with `F = f32`):
  // the member a constant tree adopts (E9.1). Each arm is resolved through its aliases.
  isF32(t: Ty, env: Env): boolean {
    try {
      const r = this.resolve(t, env);
      const arms = (r.k === "union" ? r.arms : [r]).map((a) => this.resolve(a, env));
      const nums = arms.filter((a) => a.k === "name" && NUMERIC.has(a.name));
      return nums.length === 1 && nums[0].k === "name" && nums[0].name === "f32";
    } catch { return false; }
  }
  freeze(t: Expr, env: Env): Expr {
    if (t.k === "index") {
      const recv: Expr = { k: "val", v: this.eval(t.e, env, null) };
      try { const st = this.declTy(t.e, env); if (st) frozenTy.set(recv, st); } catch { /* undeclared */ }
      return { k: "index", e: recv, i: { k: "val", v: this.eval(t.i, env, null) } };
    }
    // S2.3: a record under construction's field is stored through its binding.
    if (t.k === "member" && t.e.k === "id" && this.consFields(env.lookup(t.e.name), env)) return t;
    if (t.k === "member") return { k: "member", e: { k: "val", v: this.eval(t.e, env, null) }, name: t.name, opt: t.opt };
    return t;
  }
  // Whether a slot of `o` (field `field`, else its element or map value) is built at a union
  // with two or more numeric arms: a constant written there takes the arm its own type names,
  // not the width of the value it replaces.
  numUnionSlot(o: Val, field?: string): boolean {
    const b = builtAt.get(o as object);
    if (!b) return false;
    let t = b.t;
    try { t = this.resolve(t, b.env); } catch { return false; }
    const el = t.k === "list" ? t.el : t.k === "map" ? t.val : t.k === "rec" ? t.fields.find((f) => f.name === field)?.ty : undefined;
    if (!el) return false;
    try {
      const u = this.resolve(el, b.env);
      return u.k === "union" && this.unionArms(u, b.env).filter((a) => a.k === "name" && NUMERIC.has(a.name)).length >= 2;
    } catch { return false; }
  }
  targetTy(t: Expr, env: Env): Ty | null {
    if (t.k === "id") {
      const b = env.lookup(t.name);
      if (b?.ty) return b.ty;
      // An unannotated list binding's type is its contents' (T2.5): a call storing into it with no
      // argument to bind a type parameter binds it there.
      if (b && Array.isArray(b.v) && b.v.length) {
        const held = this.heldTy(b.v);
        if (held) return held;
        const name = b.v.every((x) => typeof x === "string") ? "string" : b.v.every((x) => typeof x === "boolean") ? "boolean" : null;
        if (name) return { k: "list", el: { k: "name", name, args: [] } };
      }
      return null;
    }
    // A frozen element or map-value place delivers at its container's declared slot type (this
    // reaches a generic call stored there).
    if (t.k === "index" && t.e.k === "val") return this.slotTy(t.e, t.e.v as Val, env);
    return null;
  }
  // The element (list) or value (map) type of the container `o` read through `recv`: its declared
  // type, else the type it was built at; null when neither is known.
  slotTy(recv: Expr | null, o: Val, env: Env): Ty | null {
    let t: Ty | null = recv ? frozenTy.get(recv) ?? null : null;
    let tenv = env;
    if (!t) { const b = builtAt.get(o as object); if (b) { t = b.t; tenv = b.env; } }
    if (!t) return null;
    try {
      const x = this.resolve(t, tenv);
      const el = x.k === "list" && Array.isArray(o) ? x.el : x.k === "map" && o instanceof VMap ? x.val : null;
      return el ? this.closeTy(el, tenv, []) : null;
    } catch { return null; }
  }
  // A store keeps the slot's numeric width: a constant adopts the value it replaces (T2.5).
  store(t: Expr, v: Val, env: Env) {
    const adopt = (old: Val, nv: Val): Val => {
      if (nv instanceof Lit) { const k = numKind(old); return k ? litTo(nv, k) : nv; }
      if (old instanceof Lit) return nv;
      const ko = numKind(old), kn = numKind(nv);
      if (ko && kn && ko !== kn) return toKind(nv, ko);
      return nv;
    };
    if (t.k === "id") {
      const b = env.lookup(t.name);
      if (!b && pendingIn(env, t.name)) throw new Trap(`'${t.name}' is written before its declaration`);
      if (!b) throw new TypeFault(`assignment to undeclared '${t.name}'`);
      if (!b.mut) throw new TypeFault(`assignment to const '${t.name}'`);
      b.v = b.ty ? this.deliver(v, b.ty, env, `assignment to '${t.name}'`) : adopt(b.v, v);
      if (!b.modUnset || this.depth === 0) b.unset = b.modUnset = false;
      return;
    }
    if (t.k === "member") {
      // S2.3: a field store into a record under construction; the record is assigned once every
      // field is.
      if (t.e.k === "id") {
        const b = env.lookup(t.e.name), fs = this.consFields(b, env);
        const ft = fs?.find((f) => f.name === t.name);
        if (b && fs && ft) {
          if (!(b.v instanceof Rec)) b.v = new Rec(new Map());
          const r = b.v as Rec;
          r.f.set(t.name, this.deliver(v, ft.ty, env, `field '${t.name}'`));
          if (fs.every((f) => r.f.has(f.name)) && (!b.modUnset || this.depth === 0)) b.unset = b.modUnset = false;
          return;
        }
      }
      const o = this.eval(t.e, env, null);
      if (!(o instanceof Rec)) throw new TypeFault("field store into " + show(o));
      // A slot built at a union of numbers keeps the arm a value names, typed or constant.
      const keep = (v instanceof Lit || numKind(v) !== null) && this.numUnionSlot(o, t.name);
      o.f.set(t.name, this.atElem(o, o.f.has(t.name) && !keep ? adopt(o.f.get(t.name)!, v) : (v instanceof Lit && !keep ? litDefault(v) : v), t.name));
      return;
    }
    if (t.k === "index") {
      const o = this.eval(t.e, env, null);
      if (o instanceof Rec && o.f.get("[]=") instanceof Fn) { this.apply(o.f.get("[]=")!, [this.eval(t.i, env, null), v]); return; }
      const opFns = builtinIndexable(o) ? null : this.opFnsFor("[]=", o, env);
      if (opFns) { this.callFn(this.pickOverload(opFns, o, env, t.e), [{ name: null, v: o, e: null }, { name: null, v: null, e: t.i }, { name: null, v, e: null }], env, 0); return; }
      if (o instanceof VMap) {
        const k = this.eval(t.i, env, null);
        const key = this.keyIn(o, k);
        const old = o.m.get(key);
        const kk = old ? old[0] : litDefault1(this.atElem(o, k, undefined, true));
        const vv = this.atElem(o, v instanceof Lit && this.numUnionSlot(o) ? v : old ? adopt(old[1], v) : this.settleOne(o, this.pinLit(o, v)));
        this.wrote(o, new KV(kk, vv) as unknown as Val);
        o.m.set(key, [kk, vv]);
        return;
      }
      const i = this.asI32(this.eval(t.i, env, null), "index");
      if (Array.isArray(o)) {
        if (i < 0 || i >= o.length) throw new Trap(`index ${i} out of range for length ${o.length}`);
        o[i] = this.atElem(o, v instanceof Lit && this.numUnionSlot(o) ? v : adopt(o[i], v));
        return;
      }
      throw new TypeFault("index store into " + show(o));
    }
    throw new TypeFault("assignment target");
  }
  // A value written into a container built at a declared type meets that type's element (or the
  // field's type), so an empty container written there is built at it (ruling 4.4).
  // A map's key is written at `t.key` (`key`), a set's element at its one type argument.
  // The key relation's string for key `k` of map or set `o`, read at `o`'s key type (T7.3).
  // A set asked for a constant its elements cannot be, through a wider `readonly` view, holds none.
  keyIn(o: Val, k: Val, map = true): string {
    let at = k;
    try { at = this.atElem(o, k, undefined, map); } catch (e) { if (map || !(e instanceof TypeFault)) throw e; }
    return keyFor(o, litDefault1(at));
  }
  atElem(o: Val, v: Val, field?: string, key = false): Val {
    const b = builtAt.get(o as object);
    if (!b) return v;
    const t = b.t;
    const el = t.k === "list" ? t.el : t.k === "map" ? (key ? t.key : t.val) : t.k === "rec" ? t.fields.find((f) => f.name === field)?.ty
      : t.k === "name" && isSetName(t.name) ? t.args[0] : undefined;
    // A constant stored there is typed at the element (T2.4). A value is converted only: an alias
    // may hold the container at another declared type, so the built type is no fit check.
    if (!el) return v;
    return v instanceof Lit ? this.deliver(v, el, b.env, "store") : this.convert(v, el, b.env);
  }
  settleOne(m: VMap, v: Val): Val {
    if (!(v instanceof Lit)) return v;
    for (const [, x] of m.m.values()) { const k = numKind(x); if (k) return litTo(v, k); }
    return v;
  }

  member(o: Val, name: string): Val {
    if (o instanceof Rec) {
      if (o.f.has(name)) return num(o.f.get(name)!);
      return null; // T4.4: an omitted field admits null
    }
    if (name === "length") {
      if (Array.isArray(o)) return o.length;
      if (typeof o === "string") return bytes(o).length;
    }
    // spec gap (owner question): a map's `.length` is accepted by the compiler but T7 names no count.
    if ((name === "size" || name === "length") && (o instanceof VMap || o instanceof VSet)) return o.m.size;
    throw new TypeFault(`member '${name}' of ${show(o)}`);
  }

  // The `self`-functions named `name` in the scope that declares the named type `v` was built
  // at, or null.
  typeHomeFns(v: Val, name: string): Fn[] | null {
    const at = v instanceof Rec ? namedAt.get(v) : undefined;
    if (!at) return null;
    const tn = at.name;
    for (let e: Env | null = at.env; e; e = e.parent) {
      const def = e.types.get(tn);
      if (!def) continue;
      // An imported type's functions live in the module that declares it.
      const home = def === "param" ? e : tyDefHome.get(def) ?? e;
      const fs = home.fns.get(name)?.filter((f) => f.decl.params[0]?.name === "self");
      return fs && fs.length ? fs : null;
    }
    return null;
  }

  // The location a `__callsite__` default reports: the callee's token, or a method call's method
  // token (E11.3), its line in its own file, and that file.
  pendingSite: { file: string; line: number; col: number } | null = null;
  siteOf(e: Extract<Expr, { k: "call" }>, env: Env): { file: string; line: number; col: number } | null {
    const f = e.f;
    const line = f.k === "id" ? f.line : f.k === "member" ? f.line : undefined;
    const col = f.k === "id" || f.k === "member" ? f.col : undefined;
    if (line === undefined || col === undefined) return null;
    const top = topEnv(env);
    let file = "entry";
    for (const [path, m] of this.fileMods) if (m && topEnv(m) === top) file = path.slice(path.lastIndexOf("/") + 1);
    return { file, line: line % 1_000_000, col };
  }

  call(e: Extract<Expr, { k: "call" }>, env: Env, exp: Ty | null = null): Val {
    if (e.f.k === "id" && e.f.name === "$finish") return this.finish(e, env);
    const site = this.siteOf(e, env);
    this.pendingSite = site;
    if (e.f.k === "member") {
      const recvE = e.f.e, name = e.f.name;
      const recv = this.eval(recvE, env, null);
      // The receiver's own calls take their sites; this call's is restored for its callee.
      this.pendingSite = site;
      // A `?.` anywhere below short-circuits the whole chain, a call through it included.
      if (recv === null && (e.f.opt || optBelow(recvE))) return null;
      if (recv instanceof Rec && recv.f.has(name)) return this.callValue(recv.f.get(name)!, e.args, env, e.line);
      if (recv instanceof StreamV && IO_FNS[name]) return IO_FNS[name]([recv, ...this.evalArgs(e.args, env)], this);
      // E11.6: a `self`-function in scope whose declared class takes the receiver's comes before
      // the receiver's built-in method of that name (the storage operations).
      if (builtinMethod(recv, name) && !(env.lookupFns(name, true) ?? []).some((f) => selfClassTakes(f.decl, recv))) {
        // A pushed generic call delivers at the list's element type.
        const el = name === "push" && Array.isArray(recv) && e.args.some((a) => a.e.k === "call") ? this.slotTy(null, recv, env) : null;
        if (el && !e.args.some((a) => a.name || a.e.k === "spread")) return this.method(recv, name, e.args.map((a) => this.eval(a.e, env, el)));
        return this.method(recv, name, this.evalArgs(e.args, env));
      }
      const fns = env.lookupFns(name, true);
      const box = env.lookup(name);
      // A binding nearer than the function shadows it, and a function value there dispatches.
      if (box && box.v instanceof Fn && nearerVar(env, name)) {
        return this.callFn(box.v, [{ name: null, v: recv, e: null }, ...e.args.map((a) => ({ name: a.name, v: null, e: a.e }))], env, e.line);
      }
      // A std builtin imported beside local `self`-functions of its name takes the receivers none
      // of them fits (`toString(self: P)` beside std:fmt's `toString`).
      let selfFns = fns ? fns.filter((f) => f.decl.params[0]?.name === "self") : [];
      // E11.4 step 3: on a list or a string, a declared `self` class disjoint from the receiver's
      // steps aside to the home module, as an imported std builtin of that class does.
      const homeHead = Array.isArray(recv) || typeof recv === "string";
      // `fits` reads a class that an alias names.
      const p0Fits = (f: Fn) => !!f.decl.params[0].ty && this.fits(recv, f.decl.params[0].ty, f.env);
      if (homeHead && selfFns.length && !selfFns.some((f) => selfClassTakes(f.decl, recv) || p0Fits(f))) selfFns = [];
      const biAside = homeHead && box && box.v instanceof Bi && !selfFns.length && this.stdBiAside(box.v, recv);
      if (
        !biAside && selfFns.length && box && box.v instanceof Bi && STD_METHOD.has(box.v.name) &&
        !selfFns.some((f) => f.decl.tparams.length > 0 || !f.decl.params[0].ty || this.fits(recv, f.decl.params[0].ty, f.env))
      ) return box.v.call([recv, ...this.evalArgs(e.args, env)], this);
      if (selfFns.length) {
        const f = this.ownMethod(selfFns, e.f.e, env) ?? this.pickOverload(selfFns, recv, env);
        return this.callFn(f, [{ name: null, v: recv, e: null }, ...e.args.map((a) => ({ name: a.name, v: null, e: a.e }))], env, e.line);
      }
      if (!biAside && box && box.v instanceof Bi && STD_METHOD.has(box.v.name)) return box.v.call([recv, ...this.evalArgs(e.args, env)], this);
      // Type-bound UFCS: with no function in scope, `x.f(..)` on a value of
      // a named type finds `f` in the module that declares the type.
      const home = this.typeHomeFns(recv, name);
      if (home) {
        const f = this.ownMethod(home, e.f.e, env) ?? this.pickOverload(home, recv, env);
        return this.callFn(f, [{ name: null, v: recv, e: null }, ...e.args.map((a) => ({ name: a.name, v: null, e: a.e }))], env, e.line);
      }
      // E11.4 step 3: a number's home is std:math, so `x.f(a)` nothing above takes is the
      // intrinsic call `f(x, a)`, through the call path that keeps its width rules.
      const numRecv = typeof recv === "number" || typeof recv === "bigint" || recv instanceof Flt || recv instanceof Lit;
      if (numRecv && NUM_HOME.has(name) && !selfFns.length) {
        let root = env;
        while (root.parent) root = root.parent;
        const bi = root.vars.get(name);
        if (bi && bi.v instanceof Bi) {
          const w = new Env(env);
          w.vars.set(name, bi);
          w.vars.set("$recv", { v: recv, ty: null, mut: false });
          const recvId: Expr = { k: "id", name: "$recv", line: e.line };
          return this.call({ ...e, f: { k: "id", name, line: e.line }, args: [{ name: null, e: recvId }, ...e.args] } as typeof e, w, exp);
        }
      }
      // E11.4 step 3: a list's or a string's method nothing above takes is its std home module's
      // export, re-exports included (`std:array` re-exports `std:str`'s `join`).
      if (!builtinMethod(recv, name)) {
        const hm = Array.isArray(recv) ? "std:array" : typeof recv === "string" ? "std:str" : null;
        const mod = hm ? (homeReExport(hm, name) ?? hm) : null;
        if (mod) {
          const lib = STD[mod]?.[name];
          if (lib) return lib([recv, ...this.evalArgs(e.args, env)], this);
          const m = this.stdModule(mod);
          const fs = m?.fns.get(name)?.filter((f) => f.decl.params[0]?.name === "self" && f.decl.params[0].ty && this.fits(recv, f.decl.params[0].ty, f.env));
          if (fs && fs.length) {
            const f = this.pickOverload(fs, recv, env);
            return this.callFn(f, [{ name: null, v: recv, e: null }, ...e.args.map((a) => ({ name: a.name, v: null, e: a.e }))], env, e.line);
          }
        }
      }
      return this.method(recv, name, this.evalArgs(e.args, env));
    }
    if (e.f.k === "id") {
      const box = env.lookup(e.f.name);
      if (!box || !nearerVar(env, e.f.name)) {
        const fns = env.lookupFns(e.f.name);
        if (fns) {
          let f = fns[0];
          // With no arguments only a candidate taking none can be called, so there is no first
          // argument to dispatch on.
          const bare = e.args.length === 0 ? fns.filter((g) => g.decl.params.every((p) => p.opt || p.def || p.rest)) : null;
          if (bare && bare.length !== 1) throw new Unsupported("overload resolution");
          if (bare) f = bare[0];
          else if (fns.length > 1) {
            const first = this.eval(e.args[0].e, env, null);
            f = this.pickOverload(fns, first, env);
            return this.callFn(f, [{ name: null, v: first, e: null }, ...e.args.slice(1).map((a) => ({ name: a.name, v: null, e: a.e }))], env, e.line);
          }
          this.unboundTyParam(f.decl, e.args, exp, e.f);
          return this.callFn(f, e.args.map((a) => ({ name: a.name, v: null, e: a.e })), env, e.line, this.callBind(f.decl, e, exp, env));
        }
      }
    }
    const f = this.eval(e.f, env, null);
    // A call of a value off a guarded chain is skipped with it, its arguments unevaluated (T5.2a).
    if (f === null && optBelow(e.f)) return null;
    if (f instanceof Fn) this.unboundTyParam(f.decl, e.args, exp, e.f);
    const bind = f instanceof Fn ? this.callBind(f.decl, e, exp, env) : null;
    // std:array's `filled<T>(n, v): T[]` takes `T` from a list destination when `v` is a constant
    // : `filled(4, 0.0)` into an `f32[]` is `filled<f32>(4, 0.0)`.
    const genericStd = (x: Expr): boolean => this.foldsAt(x, env) || (x.k === "list" && x.items.every((y) => y.k !== "spread" && genericStd(y))) ||
      (x.k === "call" && x.f.k === "id" && (x.f.name === "filled" || x.f.name === "concat") && env.lookup(x.f.name)?.v instanceof Bi);
    // std:array's `concat<T>(a: T[], b: T[]): T[]` over constant lists takes `T` from the destination too.
    if (f instanceof Bi && f.name === "concat" && exp && e.args.length === 2 && !e.args.some((a) => a.name || a.e.k === "spread") && e.args.every((a) => genericStd(a.e))) {
      return f.call(e.args.map((a) => this.eval(a.e, env, exp)), this);
    }
    if (f instanceof Bi && f.name === "filled" && exp && e.args.length === 2 && !e.args.some((a) => a.name || a.e.k === "spread") && genericStd(e.args[1].e)) {
      let el: Ty | null = null;
      try { const x = this.resolve(exp, env); if (x.k === "list") el = x.el; } catch { el = null; }
      if (el) {
        const n = this.eval(e.args[0].e, env, null);
        const v = this.convert(this.eval(e.args[1].e, env, el), el, env);
        return f.call([n, v], this);
      }
    }
    // E2.7 keeps an operand's width, and E9.1 does not make min/max/abs of constants a
    // constant: a constant argument adapts to a typed one, else takes its own default; the
    // destination does not reach it.
    if (f instanceof Bi && ["min", "max", "abs"].includes(f.name)) {
      // A shift of a constant takes a typed argument's width as a constant does (Q8), read from
      // the declarations so each argument still runs once, in order.
      // A shift of a constant, or a tree over one, takes a typed argument's width, or an i64
      // constant argument's, as a constant does.
      const shifted = (x: Expr) => !isConstTree(x) && x.k !== "if" && constLike(x);
      const pk = e.args.map((a) => shifted(a.e) || isConstTree(a.e) ? null : this.staticKind(a.e, env)).find((k) => k === "i32" || k === "i64")
        ?? (e.args.some((a) => { if (!isConstTree(a.e)) return false; let v: Val; try { v = this.eval(a.e, env, null); } catch { return false; } return v instanceof Lit && v.i !== null && numKind(litDefault(v)) === "i64"; }) ? "i64" : null);
      // 4.3: a float join, or a tree over one, beside a typed `f32` argument adopts f32 as a
      // constant does.
      const f32Peer = e.args.some((a) => !floatJoinTree(a.e) && !isConstTree(a.e) && this.staticKind(a.e, env) === "f32");
      const plain = !e.args.some((a) => a.name || a.e.k === "spread");
      const pattern = (x: Expr) => pk === "i64" && isConstTree(x) && treeHas(x, "radix") && !treeHas(x, "float");
      const args = pk && e.args.some((a) => shifted(a.e) || pattern(a.e)) && plain
        ? e.args.map((a) => this.eval(a.e, env, shifted(a.e) || pattern(a.e) ? { k: "name", name: pk, args: [] } : null))
        : f32Peer && plain && e.args.some((a) => floatJoinTree(a.e))
        ? e.args.map((a) => this.eval(a.e, env, floatJoinTree(a.e) ? { k: "name", name: "f32", args: [] } : null))
        : this.evalArgs(e.args, env);
      const typed = args.some((a) => !(a instanceof Lit) && numKind(a) !== null);
      // A constant argument that does not fit the typed `i32` beside it makes the call i64.
      if (typed && args.some((a) => numKind(a) === "i32" && !(a instanceof Lit)) && !args.some((a) => !(a instanceof Lit) && numKind(a) !== "i32")) {
        if (args.some((a) => a instanceof Lit && a.i !== null && !(a.join && a.derived && !a.wideDec) && !litHolds(a, "i32"))) {
          return f.call(args.map((a) => a instanceof Lit ? litTo(a, "i64") : typeof a === "number" ? BigInt(a) : a), this);
        }
      }
      // E9.1: a constant tree beside an `f32` argument folds in f32 arithmetic; a tree is pure.
      if (args.some((a) => !(a instanceof Lit) && numKind(a) === "f32")) {
        args.forEach((a, i) => {
          if (!(a instanceof Lit) || !this.foldsAt(e.args[i].e, env)) return;
          f32Fold = true;
          try { args[i] = this.eval(e.args[i].e, env, null); } finally { f32Fold = false; }
        });
      }
      const lits = args.filter((a) => a instanceof Lit) as Lit[];
      return f.call(args.map((a) => a instanceof Lit && !typed ? (lits.length === 2 ? pairDefault(a, lits[0] === a ? lits[1] : lits[0]) : litDefault(a)) : a), this);
    }
    return this.callValue(f, e.args, env, e.line, bind);
  }

  // The built-in storage operations (E11.4; std.md STD1.3 and its "not yet in force" list).
  method(o: Val, name: string, a: Val[]): Val {
    const settle = (xs: Val[], v: Val): Val => {
      if (!(v instanceof Lit)) return v;
      const k = xs.map(numKind).find((k) => k) ?? null;
      return k ? litTo(v, k) : v;
    };
    if (Array.isArray(o)) {
      switch (name) {
        case "push": {
          for (const v of a) {
            const w = this.atElem(o, this.pinLit(o, settle(o, v)));
            this.wrote(o, w);
            o.push(w);
          }
          return o.length; // the checker types `push` as i32, the new length (coordinator ruling)
        }
        case "pop": return o.length ? o.pop()! : null; // narrowing.md: `pop` is `T | null`
        case "clear": o.length = 0; return VOID;
        case "slice": {
          const s = a.length > 0 ? this.asI32(a[0], "slice start") : 0;
          const t = a.length > 1 ? this.asI32(a[1], "slice end") : o.length;
          // Clamped, negatives counting from the end, an empty result past each other
          // (builtin-methods-to-std.md's `slice` row; strings/slice and arrays/array-slice pin it).
          return o.slice(s, t);
        }
        // The length is fixed at entry; an index the callback has since cut off ends `map`
        // with the out-of-range trap and is skipped by `filter`.
        case "map": case "filter": {
          const n = o.length, r: Val[] = [];
          for (let i = 0; i < n; i++) {
            if (i >= o.length) { if (name === "filter") continue; throw new Trap("array index out of bounds"); }
            const x = o[i], y = this.apply(a[0], [x]);
            if (name === "map") r.push(y);
            else if (this.asBool(y, "filter predicate")) r.push(x);
          }
          return r;
        }
        // B6: the checked accessor is `T | null`: the element in range, else null, never a trap.
        case "get": { const i = this.asI32(a[0], "get index"); return i >= 0 && i < o.length ? num(o[i]) : null; }
      }
    }
    if (o instanceof VMap) {
      switch (name) {
        case "set": {
          const key = this.keyIn(o, a[0]);
          const old = o.m.get(key);
          const k = old ? old[0] : litDefault1(this.atElem(o, a[0], undefined, true)), v = this.atElem(o, this.settleOne(o, this.pinLit(o, a[1])));
          this.wrote(o, new KV(k, v) as unknown as Val);
          o.m.set(key, [k, v]);
          return VOID;
        }
        case "get": return o.m.get(this.keyIn(o, a[0]))?.[1] ?? null;
        case "has": return o.m.has(this.keyIn(o, a[0]));
        case "delete": return o.m.delete(this.keyIn(o, a[0]));
        case "keys": return [...o.m.values()].map((e) => e[0]);
        case "values": return [...o.m.values()].map((e) => e[1]);
        case "clear": o.m.clear(); return VOID;
      }
    }
    if (o instanceof VSet) {
      switch (name) {
        case "add": {
          const x = this.atElem(o, this.pinLit(o, a[0])), v = x instanceof Lit ? litDefault(x) : x;
          this.wrote(o, v);
          const key = keyFor(o, v);
          if (!o.m.has(key)) o.m.set(key, v);
          return VOID;
        }
        case "has": return o.m.has(this.keyIn(o, a[0], false));
        case "delete": return o.m.delete(this.keyIn(o, a[0], false));
        // A set's values (and keys) in insertion order (builtin-methods-to-std.md).
        case "values": case "keys": return [...o.m.values()];
        case "clear": o.m.clear(); return VOID;
      }
    }
    if (typeof o === "string") {
      switch (name) {
        case "slice": {
          const b = bytes(o);
          const s = a.length > 0 ? this.asI32(a[0], "slice start") : 0;
          const t = a.length > 1 ? this.asI32(a[1], "slice end") : b.length;
          // Byte offsets, clamped as a list slice is. A slice that cuts a code point is legal VL
          // (T1.7) but has no exact value here, where a string is text.
          try { return utf8d.decode(b.slice(s, t)); } catch { throw new Unsupported("spec gap: slice inside a code point"); }
        }
        // The string built-ins (std.md STD1 status note; builtin-methods-to-std.md's table): byte
        // offsets throughout, as `s[i]` reads a byte.
        case "bytes": { const r: Val[] = [...bytes(o)]; builtAt.set(r, { t: { k: "list", el: { k: "name", name: "u8", args: [] } }, env: new Env(null) }); return r; }
        case "charCodeAt": {
          const b = bytes(o), i = this.asI32(a[0], "index");
          if (i < 0 || i >= b.length) throw new Trap(`string index ${i} out of range`);
          return b[i];
        }
        case "cpLen": return [...o].length;
        case "isCharBoundary": {
          const b = bytes(o), i = this.asI32(a[0], "index");
          if (i === b.length) return true;
          return i >= 0 && i < b.length && (b[i] & 0xc0) !== 0x80;
        }
        case "cpAt": {
          const b = bytes(o), i = this.asI32(a[0], "index");
          if (i < 0 || i >= b.length) throw new Trap(`string index ${i} out of range`);
          if ((b[i] & 0xc0) === 0x80) return 0xfffd;
          const n = b[i] < 0x80 ? 1 : b[i] < 0xe0 ? 2 : b[i] < 0xf0 ? 3 : 4;
          try { return utf8d.decode(b.slice(i, i + n)).codePointAt(0)!; } catch { return 0xfffd; }
        }
      }
    }
    throw new Unsupported(`method '${name}' on ${show(o).slice(0, 40)}`);
  }

  apply(f: Val, args: Val[]): Val {
    if (f instanceof Fn) return this.callFn(f, args.map((v) => ({ name: null, v, e: null })), null, 0);
    if (f instanceof Bi) return f.call(args, this);
    throw new TypeFault("call of " + show(f));
  }

  // E8.4: under `as%` to an integer target, a literal tree with an operator is
  // computed on exact values and wrapped once by the cast (T2.3), and `>>>` shifts the operand's
  // carrier-width pattern and yields that width's unsigned value. Null where `e` is no such tree.
  wrapTree(e: Expr, env: Env, carrier: bigint): bigint | null {
    // A read of a literal `const` is the tree written there (E9.1).
    const held = (x: Expr): Expr | null =>
      x.k === "id" ? (env.lookup(x.name)?.tree ?? constInits.get(x.name) ?? null) : null;
    const ops = (x: Expr): number => {
      if (x.k === "int") return 0;
      const h = held(x);
      if (h) return ops(h);
      if (x.k === "un") return x.op === "-" || x.op === "~" ? ops(x.e) : -1;
      if (x.k === "bin") {
        if (!["+", "-", "*", "/", "~/", "%", "&", "|", "^", "<<", ">>", ">>>"].includes(x.op)) return -1;
        const l = ops(x.l), r = ops(x.r);
        return l < 0 || r < 0 ? -1 : 1 + l + r;
      }
      const tail = (b: Stmt[] | Expr | null): Expr | null =>
        !b ? null : !Array.isArray(b) ? b : b.length === 1 && b[0].k === "expr" ? b[0].e : null;
      if (x.k === "if") {
        const t = tail(x.t), f = tail(x.f);
        if (!t || !f) return -1;
        const a = ops(t), c = ops(f);
        return a < 0 || c < 0 ? -1 : Math.max(a, c);
      }
      if (x.k === "match") {
        let m = 0;
        for (const arm of x.arms) {
          const t = tail(arm.body);
          if (!t) return -1;
          const k = ops(t);
          if (k < 0) return -1;
          m = Math.max(m, k);
        }
        return m;
      }
      return -1;
    };
    if (ops(e) < 1) return null;
    const big = (v: Val): bigint | null =>
      v instanceof Lit ? v.i : typeof v === "number" ? BigInt(v) : typeof v === "bigint" ? v : null;
    const at = (x: Expr): bigint => {
      if (x.k === "int") return x.v;
      const h = held(x);
      if (h) return at(h);
      if (x.k === "un") return x.op === "-" ? -at(x.e) : -at(x.e) - 1n;
      if (x.k === "if") {
        const c = this.eval(x.c, env, null);
        const b = c === true ? x.t : x.f!;
        return at((b[0] as Extract<Stmt, { k: "expr" }>).e);
      }
      if (x.k === "match") {
        const v = big(this.eval(x.e, env, null));
        for (const arm of x.arms) {
          const hit = arm.pats.some((p) => p === "_" || (typeof p === "object" && "k" in p && p.k === "int" && p.v === v));
          if (hit) {
            const body = arm.body;
            return at(Array.isArray(body) ? (body[0] as Extract<Stmt, { k: "expr" }>).e : body);
          }
        }
        throw new Unsupported("spec gap: a match with no arm taken under as%");
      }
      if (x.k !== "bin") throw new Unsupported("spec gap: wrapTree leaf");
      const p = at(x.l), q = at(x.r);
      switch (x.op) {
        case "+": return p + q;
        case "-": return p - q;
        case "*": return p * q;
        case "~/": if (q === 0n) throw new Trap("integer divide by zero"); return p / q;
        case "%": if (q === 0n) throw new Trap("integer divide by zero"); return p % q;
        case "&": return p & q;
        case "|": return p | q;
        case "^": return p ^ q;
        case "<<": return p << q;
        case ">>": return p >> q;
        default: return BigInt.asUintN(Number(carrier), p) >> (q & (carrier - 1n));
      }
    };
    return at(e);
  }

  cast(e: Extract<Expr, { k: "as" }>, env: Env): Val {
    if (e.mode === "as%" && e.ty.k === "name" && (["i32", "i64"].includes(e.ty.name) || e.ty.name in SUBWORD)) {
      const x = this.wrapTree(e.e, env, e.ty.name === "i64" ? 64n : 32n);
      if (x !== null) {
        if (e.ty.name === "i64") return BigInt.asIntN(64, x);
        if (e.ty.name in SUBWORD) return lowBits(x, e.ty.name);
        return Number(BigInt.asIntN(32, x));
      }
    }
    // T2.4: a radix constant tree takes a 64-bit cast target as its width (ruling 4.2); an `i32`
    // target reads a wide tree at i64 before its range check, below. `as% i64` reads it at its
    // exact value too.
    const to64 = e.ty.k === "name" && (e.ty.name === "i64" || e.ty.name === "f64");
    const wide = to64 && (e.mode !== "as%" || (e.ty.k === "name" && e.ty.name === "i64"));
    // `as%` to any integer target applies to a radix tree's exact value, computed at i64.
    const wrapExact = e.mode === "as%" && e.ty.k === "name" && (e.ty.name === "i32" || e.ty.name in SUBWORD) &&
      isConstTree(e.e) && treeHas(e.e, "radix");
    // E8.1: the operand is read at the cast's width, a `>>>` in it included.
    const was = castOperand;
    castOperand = true;
    let v: Val;
    try { v = this.eval(e.e, env, wrapExact ? I64_TY : wide && ((isConstTree(e.e) && valueHasRadix(e.e)) || (!isConstTree(e.e) && constLike(e.e))) ? e.ty : null); }
    finally { castOperand = was; }
    const t = this.resolve(e.ty, env);
    if (t.k !== "name" || !NUMERIC.has(t.name) || (typeof v !== "boolean" && !(v instanceof Lit) && !numKind(v))) {
      // E8.6: a cast whose operand is a union selects a member.
      // A function target tests the arm the value was delivered at, as `is` does.
      const ok = this.fits(v, t, env, new Set<unknown>(), t.k === "fn");
      if (ok) return v instanceof Lit ? this.deliver(v, t, env, "cast") : v;
      // The remainder propagates where the operand is a union; over a bare type parameter the
      // miss is the function's null (as-pin-miss-positions).
      const st = this.declTy(e.e, env);
      const d = st && st.k === "name" ? env.lookupTy(st.name) : null;
      const overUnion = !(d === "param" || (d && d.bound)) && (() => { try { return !st || this.resolve(st, env).k === "union"; } catch { return true; } })();
      return this.castFail(e, "not a member", overUnion ? v : null);
    }
    const k = t.name;
    // E8.4: `as%` wraps between integer widths; a float on either side is refused.
    if (e.mode === "as%" && (k === "f64" || k === "f32")) throw new TypeFault("as% to a float");
    if (k === "u32") throw new Unsupported("no type `u32`");
    if (typeof v === "boolean") v = v ? 1 : 0; // E8.5
    // A literal join tree is no constant: it takes its type before the cast converts it.
    if (v instanceof Lit && v.join && v.derived && v.i !== null) v = litDefault(v);
    // T2.4: a constant operand takes the cast's target as its context, so `0xFFFFFFFF as i64`
    // is 4294967295; one the target cannot hold is a failed cast.
    if (v instanceof Lit && v.radix && v.lone && (k === "f64" || k === "f32")) return radixFloat(v.i!, k === "f64" ? 64 : 32, true);
    // E8.1: a radix tree computes at 64 bits under `as f64` or where a leaf makes it i64, and at 32
    // under `as f32`. A negated literal is no tree: it is its value negated (T2.3). A radix
    // shift count makes no tree a radix tree.
    if (v instanceof Lit && v.radix && !v.lone && (k === "f64" || k === "f32") && (v.join ? joinHasRadix(e.e) : valueHasRadix(e.e))) {
      const w64 = k === "f64" || v.radix === 64 || v.wideDec;
      // A second minus makes it a calculation, which `as f32` wraps at 32 bits.
      const digits = v.join && v.negLone || negatedRadix(e.e) && !(k === "f32" && e.e.k === "un" && e.e.e.k === "un");
      const n = digits ? v.i! : w64 ? wrap64(v64(v)) : BigInt.asIntN(32, v.i!);
      return radixFloat(n, k === "f64" ? 64 : 32, true);
    }
    // a radix tree as wide as i64 (a pattern over 32 bits, or a decimal leaf outside i32) is read
    // at i64 before an integer cast checks its range
    if (v instanceof Lit && v.radix && (v.radix === 64 || v.wideDec) && k !== "f64" && k !== "f32" && e.mode !== "as%") v = litTo(v, "i64");
    // `as` gives its operand no context: a float constant is its f64 default, which `as f32`
    // then converts, rounding twice (E8.1).
    if (v instanceof Lit && v.f !== null && k === "f32") return new Flt(f32Finite(v.f, Math.fround(v.f)), 32);
    // 4.1 / `as f32` / `as f64` rounds an integer constant to the nearest float, once.
    if (v instanceof Lit && v.i !== null && !v.radix && (k === "f32" || k === "f64")) return k === "f64" ? new Flt(Number(v.i), 64) : new Flt(bigToF32(v.i), 32);
    if (v instanceof Lit && e.mode !== "as%") {
      let r: Val;
      // E8.2: a cast of a constant that can never succeed is refused.
      // A join of constants is no constant: its miss is the cast's own failure.
      const never = (why: string): Val => {
        if ((v as Lit).join) return this.castFail(e, "not exact");
        throw new TypeFault(`a constant cast that never succeeds: ${why}`);
      };
      try { r = litTo(v, k in SUBWORD ? "i32" : k, true); } catch (x) { if (!(x instanceof LitFault)) throw x; return never(x.message); }
      // E8.3: a cast to a small integer checks its range; a radix constant is its 32-bit pattern there.
      if (k in SUBWORD && ((r as number) < SUBWORD[k][2] || (r as number) > SUBWORD[k][3])) return never(`${String(r)} as ${k}`);
      return r;
    }
    // Under `as% i64` a radix literal, or a chain of negations over one, is the
    // constant its digits spell, and a radix tree is its exact value.
    if (v instanceof Lit && v.radix && e.mode === "as%" && k === "i64") {
      if (v.lone || negatedRadix(e.e)) return wrap64(v.i!);
      return wrap64(v64(v));
    }
    if (wrapExact && v instanceof Lit && !v.lone && !negatedRadix(e.e)) {
      const x = v64(v);
      return k in SUBWORD ? lowBits(x, k) : wrap32(x);
    }
    if (v instanceof Lit) v = litDefault(v);
    const src = numKind(v);
    if (!src) throw new TypeFault("cast of " + show(v));
    const asBig = (x: Val): bigint | null => {
      if (typeof x === "number") return BigInt(x);
      if (typeof x === "bigint") return x;
      const f = (x as Flt).v;
      return Number.isInteger(f) ? BigInt(f) : null;
    };
    if (e.mode === "as%") {
      if (src === "f64" || src === "f32") throw new TypeFault("as% on a float");
      const x = asBig(v)!;
      if (k === "i32") return wrap32(x);
      if (k === "i64") return wrap64(x);
      if (k in SUBWORD) return lowBits(x, k);
      throw new Unsupported("as% to " + k);
    }
    if (k === "f64") return new Flt(v instanceof Flt ? v.v : Number(v), 64);
    if (k === "f32") return new Flt(Math.fround(v instanceof Flt ? v.v : Number(v)), 32);
    const x = asBig(v);
    const range: Record<string, [bigint, bigint]> = {
      i32: [BigInt(I32_MIN), BigInt(I32_MAX)], i64: [I64_MIN, I64_MAX], u8: [0n, 255n], u16: [0n, 65535n],
      i8: [-128n, 127n], i16: [-32768n, 32767n], u32: [0n, 0xffffffffn],
    };
    const [lo, hi] = range[k];
    if (x === null || x < lo || x > hi) return this.castFail(e, "not exact");
    return k === "i64" ? x : Number(x);
  }
  castFail(e: Extract<Expr, { k: "as" }>, why: string, remainder: Val = null): Val {
    if (e.mode === "as?") return null;
    if (e.mode === "as!") throw new Trap(`as! ${showTy(e.ty)}: ${why}`);
    throw new NullOut(remainder);
  }

  // T3.6 at a value join (`if` or `match`): the taken arm's value `v` beside the other arm's
  // tail `ok`; `tk` is the taken tail. A constant arm adapts to the other arm's type, read from
  // its declaration since that arm did not run; one that cannot widens the join.
  // 4.3: a join decides a radix tree's context before its destination does, so a tree that is not
  // constant, beside a typed integer arm, runs at that arm's width (a constant one is re-run in
  // `litJoin`). Otherwise the arm takes the join's own context `exp`.
  // A non-empty list literal's type when every element names one: string, boolean and integer or
  // float literals, or bindings `staticTy` types. Null otherwise.
  listLitTy(e: Extract<Expr, { k: "list" }>, env: Env): Ty | null {
    const el = (x: Expr): Ty | null => {
      if (x.k === "str") return { k: "name", name: "string", args: [] };
      if (x.k === "bool") return { k: "name", name: "boolean", args: [] };
      if (x.k === "int") return { k: "name", name: "i32", args: [] };
      if (x.k === "float") return { k: "name", name: "f64", args: [] };
      return x.k === "spread" ? null : this.staticTy(x, env);
    };
    const ts = e.items.map(el);
    if (!ts.length || ts.some((t) => t === null)) return null;
    const first = ts[0]!;
    return ts.every((t) => showTy(t!) === showTy(first)) ? { k: "list", el: first } : null;
  }
  radixArmCtx(tk: Stmt | null, ok: Stmt | null, env: Env, exp: Ty | null): Ty | null {
    // An empty list arm takes the join's type, which the other arm's list fixes (coordinator ruling
    // 2026-12-04: an empty literal takes its destination's type, and its destination is the join).
    if (tk && tk.k === "expr" && tk.e.k === "list" && tk.e.items.length === 0 && ok && ok.k === "expr") {
      try {
        const t = ok.e.k === "list" ? this.listLitTy(ok.e, env) : this.staticTy(ok.e, env);
        const r = t && !mentionsParam(t, env) ? this.resolve(t, env) : null;
        if (r && r.k === "list") return t;
      } catch { /* the context it had */ }
    }
    if (!tk || tk.k !== "expr" || isConstTree(tk.e) || !radixShaped(tk.e)) return exp;
    const k = ok && ok.k === "expr" ? this.staticKind(ok.e, env) : null;
    return k === "i32" || k === "i64" ? { k: "name", name: k, args: [] } : exp;
  }
  // The constant tree `e` read beside values of several number types `at` (T2.3).
  atSeveral(e: Expr, at: Ty, env: Env): Val {
    const v = this.convert(this.eval(e, env, at), at, env);
    return v instanceof Lit ? litDefault(v) : v;
  }
  // The one integer type `e`'s non-null type is, or null.
  coalIntKind(e: Expr, env: Env): string | null {
    try {
      const t = this.staticTy(e, env);
      const ks = t && !mentionsParam(t, env) ? this.unionArms(this.resolve(t, env), env).map((x) => this.resolve(x, env)).filter((x) => x.k !== "null").map((x) => x.k === "name" ? x.name : "") : [];
      return ks.length === 1 && (ks[0] === "i32" || ks[0] === "i64") ? ks[0] : null;
    } catch { return null; }
  }
  // `e`'s type where it is a union with several number types, else null (T2.3).
  severalNumbers(e: Expr, env: Env): Ty | null {
    try { return this.severalAt(this.staticTy(e, env), env); } catch { return null; }
  }
  // The radix constant `v` that `e` gives, read for `t`, where that has one number type, whatever it meets (T3.6),
  // else null.
  radixAt(v: Val, e: Expr, t: Ty | null, env: Env): Val | null {
    const all = t && !mentionsParam(t, env) ? this.unionArms(this.resolve(t, env), env).map((x) => this.resolve(x, env)) : [];
    const nums = all.filter((x) => x.k === "name" && NUMERIC.has(x.name));
    const r = nums.length === 1 && all.every((x) => x === nums[0] || x.k === "null" || x.k === "name") ? nums[0] : null;
    if (r?.k !== "name" || !NUMERIC.has(r.name) || !(v instanceof Lit) || !v.radix || treeHas(e, "float") || this.litMemberOf(v, t!, env) !== null) return null;
    return this.convert(isConstTree(e) ? this.eval(e, env, r) : v, r, env);
  }
  // `t` where it is a union with several number types, else null.
  severalAt(t: Ty | null, env: Env): Ty | null {
    try {
      const r = t && !mentionsParam(t, env) ? this.resolve(t, env) : null;
      if (r?.k !== "union") return null;
      const ns = this.unionArms(r, env).map((x) => this.resolve(x, env)).map((x) => x.k === "name" ? x.name : "");
      return new Set(ns.filter((n) => NUMERIC.has(n))).size > 1 ? r : null;
    } catch { return null; }
  }
  // The number type that `t` is, alone or with `null`, else null.
  numberPlace(t: Ty, env: Env): string | null {
    if (mentionsParam(t, env)) return null;
    const all = this.unionArms(this.resolve(t, env), env).map((x) => this.resolve(x, env));
    const nums = all.filter((x) => x.k !== "null");
    return nums.length === 1 && nums[0].k === "name" && NUMERIC.has(nums[0].name) ? nums[0].name : null;
  }
  litJoin(v: Val, tk: Stmt | null, ok: Stmt | null, env: Env, exp: Ty | null, nested = false): Val {
    const kOther = ok && ok.k === "expr" ? this.staticKind(ok.e, env) : null;
    // A place with several number types reads a radix arm by itself, as the decimal of its value (T2.3).
    if (v instanceof Lit && v.radix && this.severalAt(exp, env)) {
      const x = this.convert(v, exp!, env);
      return x instanceof Lit ? this.litJoin(x, null, ok, env, exp, nested) : x;
    }
    const several = v instanceof Lit && v.radix && tk?.k === "expr" && isConstTree(tk.e) && ok?.k === "expr" ? this.severalNumbers(ok.e, env) : null;
    if (several && tk?.k === "expr") return this.atSeveral(tk.e, several, env);
    const placed = kOther && tk?.k === "expr" ? this.radixAt(v, tk.e, exp, env) : null;
    if (placed) return placed;
    // A tree wider than 32 bits meets a float literal at `i64 | f64`, where it is the number it works out to (T2.3, T3.6).
    if (v instanceof Lit && v.radix === 64 && !v.lone && !v.negLone && ok?.k === "expr" && isConstTree(ok.e) && treeHas(ok.e, "float")) return litDefault(radixDecimal(v));
    // 4.3 with Q9: a float constant arm that adopts an `f32` arm folds in f32 arithmetic, as
    // at run time; a constant tree is pure, so the taken arm is evaluated again.
    // A literal f32 cannot hold keeps its default (T3.6), so only one that fits folds at f32.
    if (v instanceof Lit && v.f !== null && kOther === "f32" && Number.isFinite(Math.fround(v.f)) && !f32Fold && tk && tk.k === "expr" && isConstTree(tk.e)) {
      f32Fold = true;
      let r: Val;
      try { r = this.eval(tk.e, env, null); } finally { f32Fold = false; }
      return r instanceof Lit ? litTo(r, "f32") : r;
    }
    // 4.3: the join decides a radix tree's context before its destination does, so beside a typed
    // integer arm the tree runs at that arm's width (`0xFFFFFFFF << 26` beside an i32 is the i32
    // pattern), and only then is the join widened. A constant tree is pure, so it runs again.
    if (
      exp && (kOther === "i32" || kOther === "i64") && tk && tk.k === "expr" && isConstTree(tk.e) &&
      treeHas(tk.e, "radix") &&
      // A tree holding a decimal outside i32 is i64-wide, so an i32 arm widens to it instead
      !(kOther === "i32" && v instanceof Lit && v.wideDec)
    ) {
      let r: Val;
      try { r = this.eval(tk.e, env, { k: "name", name: kOther, args: [] }); } catch (x) { if (x instanceof Trap) throw x; r = v; }
      if (r instanceof Lit) { try { return litTo(r, kOther); } catch { return asJoin(r); } }
      return r;
    }
    // A generic's erased parameter (`any`) is no context: the join settles here. With a
    // context, a constant arm beside a typed one still takes that type when it fits.
    // An integer arm beside a decimal arm outside i32 is the pair's i64, under a destination too
    // (4.3; T2.3 for a radix arm, as `pairDefault`).
    // The other arm's constant tails, through nested joins of constants; null when one is not.
    const tails = (x: Expr): Expr[] | null => {
      if (x.k === "if") {
        const arm = (b: Stmt[] | null) => { const t = b && b.length ? b[b.length - 1] : null; return t && t.k === "expr" ? tails(t.e) : null; };
        const a = arm(x.t), b = arm(x.f);
        return a && b ? [...a, ...b] : null;
      }
      const paths = isConstTree(x) ? null : perPathJoin(x);
      return paths ? tails(paths) : isConstTree(x) ? [x] : null;
    };
    const wideOther = (): boolean => {
      if (!(v instanceof Lit) || v.i === null || kOther || !ok || ok.k !== "expr") return false;
      return (tails(ok.e) ?? []).some((t) => {
        // the arm did not run: a trap in its constant is no trap of the program
        let o: Val;
        try { o = this.eval(t, env, null); } catch (x) { if (x instanceof Trap) return false; throw x; }
        if (!(o instanceof Lit) || o.i === null) return false;
        // a radix tree is i64 when it holds a wider pattern or a decimal outside i32
        if (o.radix) return o.radix === 64 || o.wideDec;
        return o.longShift || (o.i < BigInt(I32_MIN) || o.i > BigInt(I32_MAX)) && o.i >= I64_MIN && o.i <= I64_MAX;
      });
    };
    // A nested join of constants is its hoisted twin, which has no destination.
    const twin = nested && v instanceof Lit && !kOther && !!ok && ok.k === "expr" && isConstTree(ok.e);
    if (exp && !(exp.k === "name" && exp.name === "any") && !twin) {
      const at = this.numberPlace(exp, env);
      const placed = (at === "f64" || at === "f32") && v instanceof Lit && (v.lone || v.negLone);
      if (!placed && wideOther()) return litTo(v as Lit, "i64");
      // T3.1: a constant arm the destination holds as a literal member is delivered there alone.
      if (v instanceof Lit && this.litMemberOf(v, exp, env) !== null) return v;
      // T3.6: an arm of a join whose arms are all literals is delivered at the member its own
      // value selects, so one no `i64` holds lands on a float member (T3.1).
      const lone = (x: Expr): boolean => x.k === "int" || x.k === "float" || (x.k === "un" && x.op === "-" && lone(x.e));
      if (v instanceof Lit && v.i !== null && !v.radix && (v.i < I64_MIN || v.i > I64_MAX) && tk?.k === "expr" && lone(tk.e) && ok?.k === "expr" && (tails(ok.e) ?? []).length && tails(ok.e)!.every(lone)) return v;
      if (v instanceof Lit) refuseWideBesideInt(v, kOther);
      if (v instanceof Lit && kOther && joinFits(v, kOther)) { try { return litTo(v, kOther); } catch { /* the join */ } }
      // A destination delivers a runtime arm by its own member (T3.6).
      if (!(v instanceof Lit)) return v;
      const j = asJoin(v);
      if (v.f !== null) j.arm = tk?.k === "expr" && isConstTree(tk.e) ? tk.e : v.arm;
      return j;
    }
    if (v instanceof Lit) {
      // A float arm makes the join a float context, where a radix arm is its digits' value (4.1).
      if (v.radix && v.i !== null && !kOther && ok && ok.k === "expr" && isConstTree(ok.e) && treeHas(ok.e, "float")) {
        return v.lone ? radixFloat(v.i, 64, false) : new Flt(Number(wrap64(v64(v))), 64);
      }
      if (wideOther()) return litTo(v, "i64");
      const otherTails = !kOther && ok?.k === "expr" ? tails(ok.e) : null;
      if (otherTails) {
        // An integer constant beside a float one is a float: `if c { 3 } else { 2.5 }` is f64 (T3.6).
        if (v.i !== null && !v.radix && otherTails.some((t) => treeHas(t, "float"))) {
          const f = new Lit(null, Number(v.i), false, [v.i, 1n]);
          f.join = true;
          return f;
        }
        const j = asJoin(v);
        if (v.f !== null && tk && tk.k === "expr" && isConstTree(tk.e)) j.arm = tk.e;
        else if (v.f !== null) j.arm = v.arm;
        return j;
      }
      if (!kOther) return litDefault(v);
      if (joinFits(v, kOther)) { try { return litTo(v, kOther); } catch { /* the default */ } }
      if (v.radix && (kOther === "f32" || kOther === "f64")) return litDefault(radixDecimal(v, false));
      const d = litDefault(v), dk = numKind(d)!;
      return WIDENS[kOther]?.includes(dk) ? d : WIDENS[dk]?.includes(kOther) ? toKind(d, kOther) : d;
    }
    const kv = numKind(v);
    if (kv && ok && ok.k === "expr" && isConstTree(ok.e)) {
      let lit: Lit;
      try { lit = this.eval(ok.e, env, null) as Lit; } catch (x) { if (x instanceof Trap) return v; throw x; }
      if (!joinFits(lit, kv)) { const dk = numKind(litDefault(lit))!; if (WIDENS[kv]?.includes(dk)) return toKind(v, dk); }
    }
    // T4.10: two records with the same field names join field-by-field; a narrower numeric field widens.
    if (v instanceof Rec && (!exp || (exp.k === "name" && exp.name === "any")) && ok && ok.k === "expr") {
      return this.joinRecWith(v, [ok.e], env);
    }
    // Two typed numbers join as the wider type if that holds every value of the other; otherwise, and
    // where a type is asked for, each keeps its own (T3.6).
    return kv && kOther && (!exp || (exp.k === "name" && exp.name === "any")) && WIDENS[kv]?.includes(kOther) ? toKind(v, kOther) : v;
  }

  joinRecWith(v: Rec, others: Expr[], env: Env): Rec {
    let out = v;
    for (const oe of others) {
      if (oe.k !== "obj" || oe.fields.length !== out.f.size) continue;
      if (!oe.fields.every((f) => out.f.has(f.name))) continue;
      for (const f of oe.fields) {
        const cur = out.f.get(f.name);
        if (cur === undefined) continue;
        const kv = cur instanceof Lit ? numKind(litDefault(cur)) : numKind(cur);
        if (!kv) continue;
        let ko = this.staticKind(f.e, env);
        if (!ko && isConstTree(f.e)) {
          try {
            const ov = this.eval(f.e, env, null);
            ko = ov instanceof Lit ? numKind(litDefault(ov)) : numKind(ov);
          } catch { /* ignore */ }
        }
        if (ko && kv !== ko && WIDENS[kv]?.includes(ko)) {
          if (out === v && held.has(v)) out = new Rec(new Map(v.f));
          out.f.set(f.name, cur instanceof Lit ? litTo(cur, ko) : toKind(cur, ko));
        }
      }
    }
    return out;
  }

  match(e: Extract<Expr, { k: "match" }>, env: Env, exp: Ty | null): Val {
    exp = joinExp(e, exp);
    const targ = this.typeSubject(e.e, env);
    if (targ) {
      const arm = e.arms.find((a) => a.pats.some((p) => p === "_" || this.typeFits(targ, p as Ty, env)));
      if (!arm) throw new TypeFault("no arm of the type match accepts " + showTy(targ));
      return Array.isArray(arm.body) ? this.execBlock(arm.body, new Env(env)) : this.eval(arm.body, env, exp);
    }
    const v = this.eval(e.e, env, null);
    // Over a value scrutinee (an integer or a literal union) no type but `null` is a
    // pattern, so a name that is both a literal-valued constant and a type is the constant.
    const valueScrutinee = typeof v === "number" || typeof v === "bigint" || typeof v === "string" || v instanceof Lit;
    const constPat = (name: string) => {
      const b = env.lookup(name);
      if (!b || b.mut) return false;
      return !env.lookupTy(name) || (valueScrutinee && (typeof b.v === "number" || typeof b.v === "bigint" || typeof b.v === "string" || b.v instanceof Lit));
    };
    const isValuePat = (p: (typeof e.arms)[number]["pats"][number]) =>
      p === "_" || ("k" in p && ["int", "str", "bool", "null", "un", "float"].includes(p.k)) ||
      ("k" in p && p.k === "name" && constPat(p.name));
    // A value pattern fits only when it equals the value, by the arm loop's own equality.
    const valueHit = (p: (typeof e.arms)[number]["pats"][number]) => {
      if (p === "_") return true;
      if ("k" in p && ["int", "str", "bool", "null", "un", "float"].includes(p.k)) return equal(v, this.eval(p as Expr, env, null), true);
      return "k" in p && p.k === "name" && equal(v, env.lookup(p.name)!.v, true);
    };
    // A record no arm fits exactly takes its delivered arm, else its first width-conforming one.
    const fitsAny = e.arms.some((a) => a.pats.some((p) => isValuePat(p) ? valueHit(p) : this.isTest(v, p as Ty, env)));
    const patTys = e.arms.flatMap((a) => a.pats.filter((p) => !isValuePat(p)).map((p) => this.resolve(p as Ty, env)));
    // Tier 3 reads the scrutinee's union in its declared order, as `is` does.
    const sst = this.staticTy(e.e, env);
    const su = sst && !mentionsParam(sst, env) ? this.resolve(sst, env) : null;
    const order = su && su.k === "union" ? this.unionArms(su, env).filter((a) => patTys.some((p) => this.canonTy(p, env) === this.canonTy(a, env))) : patTys;
    const fb = !fitsAny && v instanceof Rec ? this.fallbackArm(v, order, env, e.e) : null;
    const widthArm = fb
      ? e.arms.find((a) => a.pats.some((p) => !isValuePat(p) && this.canonTy(p as Ty, env) === this.canonTy(fb, env)))
      : undefined;
    const json = this.jsonSubject(e.e, env);
    for (const arm of widthArm ? [widthArm] : e.arms) {
      const hit = arm === widthArm || arm.pats.some((p) => {
        if (p === "_") return true;
        if ("k" in p && ["int", "str", "bool", "null", "un", "float"].includes(p.k)) return equal(v, this.eval(p as Expr, env, null), true);
        if ("k" in p && p.k === "name" && constPat(p.name)) return equal(v, env.lookup(p.name)!.v, true); // S7.6
        return this.isTest(v, p as Ty, env);
      });
      // A type arm over a `Json` value walks the shape as a deep `is` does, and its body reads
      // the subject through the converted copy.
      let armEnv = env;
      if (!hit && json) {
        const deep = arm.pats.map((p) => p === "_" || isValuePat(p) || this.isOwnArm(e.e, p as Ty, env) ? null : this.deepWalk(v, p as Ty, env, 0)).find((w) => w?.ok);
        if (!deep) continue;
        armEnv = new Env(env);
        if (e.e.k === "id") armEnv.vars.set(e.e.name, { v: deep.v, ty: null, mut: true });
        else { const pk = placeKey(e.e); if (!pk) continue; armEnv.places.set(pk, deep.v); activePlaces++; }
      } else if (!hit) continue;
      // A binding arm is `if u is A { const a = u.a; … }`: each named field binds in the arm.
      if (arm.binds && v instanceof Rec) {
        armEnv = new Env(armEnv);
        // `A{x: a}` binds field `x` as `a`.
        for (const b of arm.binds) { const [f, n] = b.includes(":") ? b.split(":") : [b, b]; armEnv.vars.set(n, { v: num(v.f.get(f) ?? null), ty: null, mut: false }); }
      }
      // 4.3: one join rule for every join form, so a `match` joins its arms as an `if` does.
      const others = e.arms.filter((a) => a !== arm).map(armTail), peer = this.joinPeer(others, env);
      const r = Array.isArray(arm.body)
        ? this.execBlock(arm.body, new Env(armEnv))
        : this.eval(arm.body, armEnv, this.radixArmCtx(armTail(arm), peer, env, exp));
      const kinds = r instanceof Lit && r.radix ? others.map((o) => o?.k === "expr" ? this.staticKind(o.e, env) : null) : [];
      const own = armTail(arm);
      const nums = [...new Set(kinds)].filter((k) => k !== null && NUMERIC.has(k)) as string[];
      if (nums.length > 1 && own?.k === "expr") return this.radixAt(r, own.e, exp, env) ?? this.atSeveral(own.e, { k: "union", arms: nums.map((name) => ({ k: "name", name, args: [] })) }, env);
      return this.litJoin(r, armTail(arm), peer, env, exp);
    }
    throw new TypeFault("no match arm fits " + show(v));
  }

  // The arm among `others` that decides a join of more than two arms: a typed one, else a float
  // constant tree, else a decimal outside i32, else any constant tree, else the first.
  joinPeer(others: (Stmt | null)[], env: Env): Stmt | null {
    const tree = (s: Stmt | null) => s && s.k === "expr" && isConstTree(s.e) ? s.e : null;
    const typed = others.find((s) => s && s.k === "expr" && this.staticKind(s.e, env));
    if (typed) return typed;
    const flt = others.find((s) => { const t = tree(s); return t !== null && treeHas(t, "float"); });
    if (flt) return flt;
    const wide = others.find((s) => {
      const t = tree(s);
      if (t === null || treeHas(t, "radix")) return false;
      const o = this.eval(t, env, null);
      return o instanceof Lit && o.i !== null && (o.i < BigInt(I32_MIN) || o.i > BigInt(I32_MAX));
    });
    return wide ?? others.find((s) => tree(s) !== null) ?? others[0] ?? null;
  }
}

// ── builtins and the std subset ────────────────────────────────────────────────────

// Operators and getters are not imported by name: they merge program-wide and dispatch on the
// receiver's type, so a module's join its importer's.
// A module's getters reach its importer by name; its operators do not (E17.1, `opFnsFor`).
function mergeGetters(m: Env, env: Env) {
  for (const [k, fs] of m.fns) {
    if (/^[A-Za-z_]\w*$/.test(k) || OPERATOR_NAMES.has(k)) continue;
    const have = env.fns.get(k) ?? [];
    env.fns.set(k, [...have, ...fs.filter((f) => !have.includes(f))]);
  }
}
const OPERATOR_NAMES = new Set(["[]", "[]=", "+", "-", "*", "/", "~/", "%", "^", "<", "<=", ">", ">="]);

// A parameter type spelled out in its module's scope, by module (see `argTy` in `callFn`).
const closedArg = new WeakMap<Ty, Map<Env, Ty | null>>();
// A function's declared result type, by the scope of the other module that declares it, so a
// static type read at a call there resolves where its names are.
const tyHome = new WeakMap<Ty, Env>();
// The outermost scope above `e`: each module, and the program, has its own.
function topEnv(e: Env): Env {
  while (e.parent) e = e.parent;
  return e;
}

// The std module a table entry was imported from.
const stdBiFrom = new WeakMap<Bi, string>();
// The std modules read off their source, in the coordinator's coverage order (cases-known README).
const STD_SOURCE = new Set(["std:array", "std:str", "std:math", "std:buffer", "std:fmt", "std:json", "std:utf8", "std:utf16", "std:bytes", "std:test"]);
// The std:math intrinsics a number receiver's method names (E11.4 step 3, home module std:math).
const NUM_HOME = new Set(["abs", "ceil", "copysign", "floor", "max", "min", "nearest", "sqrt", "trunc", "clz", "ctz", "popcnt", "rotl", "rotr", "f32bits", "f32fromBits", "f64bits", "f64fromBits"]);
// The other intrinsics of `vl:intrinsics`, which std:math does not export.
const UNSIGNED = new Set(["divU", "geU", "gtU", "leU", "ltU", "remU"]);
// The module a std home module re-exports `name` from (`export { join } from "std:str"` in
// std:array), read off its source; undefined when it does not re-export the name.
const homeReExports = new Map<string, Map<string, string>>();
function homeReExport(home: string, name: string): string | undefined {
  if (!homeReExports.has(home)) {
    const m = new Map<string, string>();
    let src = "";
    try { src = readFileSync(new URL("../../std/" + home.slice(4) + ".vl", import.meta.url), "utf8"); } catch { /* none */ }
    for (const r of src.matchAll(/^export \{ ([^}]*) \} from "([^"]+)"/gm)) {
      for (const n of r[1].split(",")) m.set(n.trim(), r[2]);
    }
    homeReExports.set(home, m);
  }
  return homeReExports.get(home)!.get(name);
}

const STD_METHOD = new Set(["reverse", "reversed", "concat", "insert", "indexOf", "includes", "lastIndexOf", "toString", "filled"]);

function mentionsParam(t: Ty, env: Env): boolean {
  switch (t.k) {
    case "name": return env.lookupTy(t.name) === "param" || t.args.some((a) => mentionsParam(a, env));
    case "list": return mentionsParam(t.el, env);
    case "map": return mentionsParam(t.key, env) || mentionsParam(t.val, env);
    case "union": return t.arms.some((a) => mentionsParam(a, env));
    case "rec": return t.fields.some((f) => mentionsParam(f.ty, env));
    case "fn": return t.params.some((a) => mentionsParam(a, env)) || mentionsParam(t.ret, env);
    case "inter": return t.arms.some((a) => mentionsParam(a, env));
    case "not": return mentionsParam(t.t, env);
    default: return false;
  }
}

// The names a module declares only as a top-level `const` bound to a constant tree; any other declaration
// of the name (a `let`, a parameter, a function) leaves it out, so shadowing never misreads one.
let constNames = new Set<string>();
const constInits = new Map<string, Expr>();
function collectConstNames(prog: Stmt[]) {
  const good = new Set<string>(), bad = new Set<string>();
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) { for (const y of x) walk(y); return; }
    if (!x || typeof x !== "object") return;
    const o = x as { k?: string; kind?: string; name?: string; e?: Expr | null; ty?: unknown; params?: { name: string }[]; v?: string; v2?: string | null };
    if (o.k === "let" && o.name && !top.has(x as object)) bad.add(o.name);
    if (o.params) for (const p of o.params) bad.add(p.name);
    if ((o.k === "forIn" || o.k === "forRange") && o.v) { bad.add(o.v); if (o.v2) bad.add(o.v2); }
    if (o.k === "fn" && (o as { fn?: { name: string } }).fn) bad.add((o as { fn: { name: string } }).fn.name);
    for (const y of Object.values(o)) if (y && typeof y === "object") walk(y);
  };
  constNames = good; // a `const` over an earlier one is a constant too (T2.4)
  // Only a module's own `const`s: a block-local one is read in its scope's order.
  const top = new Set<object>(prog);
  for (const st of prog) {
    if (st.k !== "let") continue;
    if (st.kind === "const" && !st.ty && st.e && isConstTree(st.e)) good.add(st.name); else bad.add(st.name);
  }
  walk(prog);
  constNames = new Set([...good].filter((n) => !bad.has(n)));
  constInits.clear();
  for (const st of prog) if (st.k === "let" && constNames.has(st.name) && st.e) constInits.set(st.name, st.e);
}

function isNumLit(e: Expr): boolean {
  return e.k === "int" || e.k === "float" || (e.k === "un" && e.op === "-" && isNumLit(e.e));
}

// Whether the type `t` names `name` anywhere in it.
// Whether `name` occurs in `t` only as a list's element, reached through lists, records and union
// arms; an occurrence anywhere else (bare, a map's key or value, a function, `!T`) is not.
function listOnly(t: Ty, name: string): boolean {
  switch (t.k) {
    case "list": return (t.el.k === "name" && t.el.name === name && t.el.args.length === 0) || listOnly(t.el, name);
    case "rec": return t.fields.every((f) => listOnly(f.ty, name));
    case "union": return t.arms.every((a) => listOnly(a, name));
    case "lit": case "null": return true;
    default: return !mentions(t, name);
  }
}

function mentions(t: Ty, name: string): boolean {
  switch (t.k) {
    case "name": return (t.name === name && t.args.length === 0) || t.args.some((a) => mentions(a, name));
    case "list": return mentions(t.el, name);
    case "map": return mentions(t.key, name) || mentions(t.val, name);
    case "union": return t.arms.some((a) => mentions(a, name));
    case "rec": return t.fields.some((f) => mentions(f.ty, name));
    case "fn": return t.params.some((a) => mentions(a, name)) || mentions(t.ret, name);
    case "lit": case "null": return false;
    case "inter": return t.arms.some((a) => mentions(a, name));
    case "not": return mentions(t.t, name);
    case "typeof": return false;
  }
}

function subst(t: Ty, m: Map<string, Ty>): Ty {
  switch (t.k) {
    case "name": return t.args.length === 0 && m.has(t.name) ? m.get(t.name)! : { k: "name", name: t.name, args: t.args.map((a) => subst(a, m)) };
    case "list": return { k: "list", el: subst(t.el, m) };
    case "map": return { ...t, key: subst(t.key, m), val: subst(t.val, m) };
    case "union": return { k: "union", arms: t.arms.map((a) => subst(a, m)) };
    case "rec": return { k: "rec", fields: t.fields.map((f) => ({ ...f, ty: subst(f.ty, m) })) };
    case "fn": return { k: "fn", params: t.params.map((a) => subst(a, m)), ret: subst(t.ret, m) };
    case "inter": return { k: "inter", arms: t.arms.map((a) => subst(a, m)) };
    case "not": return { k: "not", t: subst(t.t, m) };
    default: return t;
  }
}

function num(v: Val): Val { return v instanceof Lit ? litDefault(v) : v; }

// Linear memory, for a std module read off its own source and nothing else (coordinator ruling,
// cases-known README): std:buffer's meaning is memory, so the oracle reads it there; a program's
// own intrinsic call still finds no such name. Pages are made on first touch, so a large `grow`
// costs nothing until written. One thread: an atomic is its plain load or compare-and-swap.
const PAGE = 65536, MAX_PAGES = 65536;
export class Mem {
  pages = new Map<number, Uint8Array>();
  size = 1;
  at(addr: number, n: number): DataView {
    if (addr < 0 || addr + n > this.size * PAGE) throw new Trap("memory access out of bounds");
    const p = Math.floor(addr / PAGE), o = addr % PAGE;
    if (o + n <= PAGE) {
      let b = this.pages.get(p);
      if (!b) { b = new Uint8Array(PAGE); this.pages.set(p, b); }
      return new DataView(b.buffer, o, n);
    }
    // An access straddling two pages is copied through a scratch view and written back by `put`.
    const t = new Uint8Array(n);
    for (let i = 0; i < n; i++) t[i] = this.byte(addr + i);
    return new DataView(t.buffer);
  }
  byte(addr: number): number { return this.pages.get(Math.floor(addr / PAGE))?.[addr % PAGE] ?? 0; }
  setByte(addr: number, v: number) {
    const p = Math.floor(addr / PAGE);
    let b = this.pages.get(p);
    if (!b) { b = new Uint8Array(PAGE); this.pages.set(p, b); }
    b[addr % PAGE] = v & 0xff;
  }
  put(addr: number, n: number, w: (d: DataView) => void) {
    const d = this.at(addr, n);
    w(d);
    if (d.byteLength === n && d.buffer.byteLength === n) for (let i = 0; i < n; i++) this.setByte(addr + i, d.getUint8(i));
  }
}
const memOf = new WeakMap<Interp, Mem>();
function installMemIntrinsics(env: Env) {
  const def = (name: string, f: (a: Val[], c: Interp, m: Mem) => Val) =>
    env.vars.set(name, {
      v: new Bi(name, (a, c) => {
        let m = memOf.get(c);
        if (!m) { m = new Mem(); memOf.set(c, m); }
        return f(a, c, m);
      }),
      ty: null,
      mut: false,
    });
  const addr = (c: Interp, v: Val) => c.asI32(v, "address") >>> 0;
  const i32 = (c: Interp, v: Val) => c.asI32(v, "value");
  const i64 = (v: Val) => toKind(v, "i64") as bigint;
  const f64 = (v: Val) => (toKind(v, "f64") as Flt).v;
  def("__heap_base__", () => 1024);
  def("__heap_limit__", () => 2147483640);
  def("__memory_shared__", () => false);
  def("__memory_size__", (_a, _c, m) => m.size);
  def("__memory_grow__", (a, c, m) => {
    const n = i32(c, a[0]), old = m.size;
    if (n < 0 || old + n > MAX_PAGES) return -1;
    m.size = old + n;
    return old;
  });
  def("__memory_fill__", (a, c, m) => {
    const d = addr(c, a[0]), v = i32(c, a[1]), n = i32(c, a[2]) >>> 0;
    m.at(d, n);
    for (let i = 0; i < n; i++) m.setByte(d + i, v);
    return VOID;
  });
  def("__memory_copy__", (a, c, m) => {
    const d = addr(c, a[0]), s = addr(c, a[1]), n = i32(c, a[2]) >>> 0;
    m.at(d, n); m.at(s, n);
    const t: number[] = [];
    for (let i = 0; i < n; i++) t.push(m.byte(s + i));
    for (let i = 0; i < n; i++) m.setByte(d + i, t[i]);
    return VOID;
  });
  def("__load_i8__", (a, c, m) => m.at(addr(c, a[0]), 1).getInt8(0));
  def("__load_u8__", (a, c, m) => m.at(addr(c, a[0]), 1).getUint8(0));
  def("__load_i16__", (a, c, m) => m.at(addr(c, a[0]), 2).getInt16(0, true));
  def("__load_u16__", (a, c, m) => m.at(addr(c, a[0]), 2).getUint16(0, true));
  def("__load_i32__", (a, c, m) => m.at(addr(c, a[0]), 4).getInt32(0, true));
  def("__load_i64__", (a, c, m) => m.at(addr(c, a[0]), 8).getBigInt64(0, true));
  def("__atomic_load_i64__", (a, c, m) => m.at(addr(c, a[0]), 8).getBigInt64(0, true));
  def("__load_f32__", (a, c, m) => new Flt(m.at(addr(c, a[0]), 4).getFloat32(0, true), 32));
  def("__load_f64__", (a, c, m) => new Flt(m.at(addr(c, a[0]), 8).getFloat64(0, true), 64));
  def("__store_i8__", (a, c, m) => { m.put(addr(c, a[0]), 1, (d) => d.setInt8(0, i32(c, a[1]) << 24 >> 24)); return VOID; });
  def("__store_i16__", (a, c, m) => { m.put(addr(c, a[0]), 2, (d) => d.setInt16(0, i32(c, a[1]) << 16 >> 16, true)); return VOID; });
  def("__store_i32__", (a, c, m) => { m.put(addr(c, a[0]), 4, (d) => d.setInt32(0, i32(c, a[1]), true)); return VOID; });
  def("__store_i64__", (a, c, m) => { m.put(addr(c, a[0]), 8, (d) => d.setBigInt64(0, i64(a[1]), true)); return VOID; });
  def("__store_f32__", (a, c, m) => { m.put(addr(c, a[0]), 4, (d) => d.setFloat32(0, f64(a[1]), true)); return VOID; });
  def("__store_f64__", (a, c, m) => { m.put(addr(c, a[0]), 8, (d) => d.setFloat64(0, f64(a[1]), true)); return VOID; });
  def("__atomic_rmw_cmpxchg_i64__", (a, c, m) => {
    const p = addr(c, a[0]), old = m.at(p, 8).getBigInt64(0, true);
    if (old === i64(a[1])) m.put(p, 8, (d) => d.setBigInt64(0, i64(a[2]), true));
    return old;
  });
  // A string from `len` UTF-8 bytes of `xs` from `at` (std:fmt's digit buffer).
  def("__str_from_bytes__", (a, c) => {
    const xs = a[0] as Val[], at = c.asI32(a[1], "offset"), n = c.asI32(a[2], "length");
    if (!Array.isArray(xs) || at < 0 || n < 0 || at + n > xs.length) throw new Trap("__str_from_bytes__ out of range");
    return new TextDecoder().decode(new Uint8Array(xs.slice(at, at + n).map((x) => c.asI32(x, "byte") & 0xff)));
  });
  def("__str_take_bytes__", (a, c) => {
    const xs = a[0] as Val[], n = c.asI32(a[1], "length");
    if (!Array.isArray(xs) || n < 0 || n > xs.length) throw new Trap("__str_take_bytes__ out of range");
    return new TextDecoder().decode(new Uint8Array(xs.slice(0, n).map((x) => c.asI32(x, "byte") & 0xff)));
  });
  def("__str_index_of__", (a, c) => byteIndexOf(a[0] as string, a[1] as string, c.asI32(a[2], "from")));
  def("__array_new_default__", (a, c) => {
    const n = c.asI32(a[0], "__array_new_default__ count");
    if (n < 0) throw new Trap("__array_new_default__: negative count");
    return new Array(n).fill(0);
  });
}

function installBuiltins(env: Env) {
  const def = (name: string, f: (a: Val[], c: Interp) => Val) => env.vars.set(name, { v: new Bi(name, f), ty: null, mut: false });
  def("print", (a, c) => {
    if (a.length !== 1) throw new TypeFault("print takes one argument");
    c.out.push(c.partial + c.render(a[0]));
    c.partial = "";
    return VOID;
  });
  def("__trap__", () => { throw new Trap("__trap__"); });
  def("__array_new__", (a, c) => {
    const n = c.asI32(a[0], "__array_new__ count");
    if (n < 0) throw new Trap("__array_new__: negative count");
    return new Array(n).fill(num(a[1]));
  });
  def("Map", () => new VMap());
  def("Set", () => new VSet());
  def("IdentityMap", () => new VMap(true));
  def("IdentitySet", () => new VSet(true));
  const fl = (g: (x: number) => number) => (a: Val[]) => {
    // An integer operand widens into the f64 operation, as it does for `/` (float-opcodes-f64).
    let v = num(a[0]);
    if (typeof v === "number") v = new Flt(v, 64);
    if (!(v instanceof Flt)) throw new TypeFault("float intrinsic on " + show(v));
    return new Flt(v.w === 32 ? Math.fround(g(v.v)) : g(v.v), v.w);
  };
  def("trunc", fl(Math.trunc));
  def("floor", fl(Math.floor));
  def("ceil", fl(Math.ceil));
  def("sqrt", fl(Math.sqrt));
  def("nearest", fl((x) => {
    const r = Math.round(x);
    return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : (Object.is(x, -0) ? -0 : r); // ties to even
  }));
  def("abs", (a) => {
    const v = num(a[0]);
    if (typeof v === "number") return v < 0 ? (-v | 0) : v; // E2.7: abs(MIN) wraps to MIN
    if (typeof v === "bigint") return v < 0n ? wrap64(-v) : v;
    if (v instanceof Flt) return new Flt(Math.abs(v.v), v.w);
    throw new TypeFault("abs of " + show(v));
  });
  const mm = (pick: (c: boolean) => boolean) => (a: Val[]) => {
    if (a.length !== 2) throw new TypeFault("min/max take two arguments");

    const k = a[0] instanceof Lit ? (a[1] instanceof Lit ? numKind(litDefault(a[0])) : numKind(a[1])) : a[1] instanceof Lit ? numKind(a[0]) : wider(numKind(a[0])!, numKind(a[1])!);
    const x = toKind(a[0], k!), y = toKind(a[1], k!);
    if (x instanceof Flt) {
      const p = x.v, q = (y as Flt).v;
      if (Number.isNaN(p) || Number.isNaN(q)) return new Flt(NaN, x.w);
      // f64.min/max order the zeros: min(0, -0) is -0, max(-0, 0) is 0.
      if (p === 0 && q === 0) return new Flt(pick(true) ? (Object.is(p, -0) || Object.is(q, -0) ? -0 : 0) : (Object.is(p, -0) && Object.is(q, -0) ? -0 : 0), x.w);
      return pick(compare("<", x, y)) ? x : y;
    }
    return pick(compare("<", x, y)) ? x : y;
  };
  def("min", mm((lt) => lt));
  def("max", mm((lt) => !lt));
  // The ambient integer intrinsics (M5.3), at their operand's width: i32 or i64.
  const int = (name: string, n: number, f32: (x: number[]) => number | boolean, f64: (x: bigint[]) => bigint | boolean) =>
    def(name, (a) => {
      if (a.length !== n) throw new TypeFault(`${name} takes ${n} argument(s)`);
      const v = a.map(num);
      if (v.every((x) => typeof x === "number")) { const r = f32(v as number[]); return typeof r === "boolean" ? r : r | 0; }
      if (v.every((x) => typeof x === "bigint" || typeof x === "number")) { const r = f64(v.map((x) => BigInt(x as number | bigint))); return typeof r === "boolean" ? r : wrap64(r); }
      throw new TypeFault(`${name} of ${v.map(show).join(", ")}`);
    });
  const u32 = (x: number) => x >>> 0, u64 = (x: bigint) => BigInt.asUintN(64, x);
  const bits64 = (x: bigint) => u64(x).toString(2).padStart(64, "0");
  int("clz", 1, ([x]) => Math.clz32(x), ([x]) => BigInt(bits64(x).indexOf("1") < 0 ? 64 : bits64(x).indexOf("1")));
  int("ctz", 1, ([x]) => x === 0 ? 32 : 31 - Math.clz32(x & -x), ([x]) => { const b = bits64(x), i = b.lastIndexOf("1"); return BigInt(i < 0 ? 64 : 63 - i); });
  int("popcnt", 1, ([x]) => u32(x).toString(2).replace(/0/g, "").length, ([x]) => BigInt(bits64(x).replace(/0/g, "").length));
  int("rotl", 2, ([x, k]) => (x << (k & 31)) | (x >>> ((32 - (k & 31)) & 31)), ([x, k]) => { const r = k & 63n; return u64(x << r) | (u64(x) >> ((64n - r) & 63n)); });
  int("rotr", 2, ([x, k]) => (x >>> (k & 31)) | (x << ((32 - (k & 31)) & 31)), ([x, k]) => { const r = k & 63n; return (u64(x) >> r) | u64(x << ((64n - r) & 63n)); });
  const div0 = (d: number | bigint) => { if (d === 0 || d === 0n) throw new Trap("integer divide by zero"); };
  int("divU", 2, ([x, y]) => { div0(y); return Math.floor(u32(x) / u32(y)); }, ([x, y]) => { div0(y); return u64(x) / u64(y); });
  int("remU", 2, ([x, y]) => { div0(y); return u32(x) % u32(y); }, ([x, y]) => { div0(y); return u64(x) % u64(y); });
  int("ltU", 2, ([x, y]) => u32(x) < u32(y), ([x, y]) => u64(x) < u64(y));
  int("leU", 2, ([x, y]) => u32(x) <= u32(y), ([x, y]) => u64(x) <= u64(y));
  int("gtU", 2, ([x, y]) => u32(x) > u32(y), ([x, y]) => u64(x) > u64(y));
  int("geU", 2, ([x, y]) => u32(x) >= u32(y), ([x, y]) => u64(x) >= u64(y));
  def("copysign", (a) => {
    // The width `floatIntrWidth` gives: a literal operand adopts its peer's float width, and an
    // integer operand widens to f64.
    const flt = (k: string | null) => k === "f32" ? "f32" : "f64";
    const k = a[0] instanceof Lit ? (a[1] instanceof Lit ? "f64" : flt(numKind(a[1]))) : a[1] instanceof Lit ? flt(numKind(a[0])) : flt(wider(flt(numKind(a[0])), flt(numKind(a[1]))));
    const x = num(toKind(a[0], k)), y = num(toKind(a[1], k));
    if (!(x instanceof Flt) || !(y instanceof Flt)) throw new TypeFault("copysign of " + show(x));
    const neg = y.v < 0 || Object.is(y.v, -0);
    return new Flt(neg ? -Math.abs(x.v) : Math.abs(x.v), x.w);
  });
  // A float's bit pattern and back (docs/guide/bytes.md).
  const dv = new DataView(new ArrayBuffer(8));
  // A constant argument rounds once, at the parameter's type (E9.1).
  const at = (v: Val, k: string) => v instanceof Lit ? litTo(v, k) : v;
  // JavaScript's own arithmetic gives the canonical NaN with its sign set; its bits read as the canonical one's.
  def("f32bits", (a) => { const x = at(a[0], "f32"); if (!(x instanceof Flt) || x.w !== 32) throw new TypeFault("f32bits of " + show(x)); dv.setFloat32(0, x.v); const b = dv.getInt32(0); return b === (0xffc00000 | 0) ? 0x7fc00000 : b; });
  def("f64bits", (a) => { const x = at(a[0], "f64"); if (!(x instanceof Flt)) throw new TypeFault("f64bits of " + show(x)); dv.setFloat64(0, x.v); const b = dv.getBigInt64(0); return b === -0x8000000000000n ? 0x7ff8000000000000n : b; });
  def("f32fromBits", (a) => { const x = at(a[0], "i32"); if (typeof x !== "number") throw new TypeFault("f32fromBits of " + show(x)); dv.setInt32(0, x); return new Flt(dv.getFloat32(0), 32); });
  def("f64fromBits", (a) => { const x = at(a[0], "i64"); if (typeof x !== "bigint" && typeof x !== "number") throw new TypeFault("f64fromBits of " + show(x)); dv.setBigInt64(0, BigInt(x)); return new Flt(dv.getFloat64(0), 64); });
  // A code point, or a list of them, as the UTF-8 string they spell (M5.3).
  const cps = (xs: Val[]) => String.fromCodePoint(...xs.map((x) => { const n = num(x); if (typeof n !== "number") throw new TypeFault("code point " + show(n)); return n; }));
  def("fromCodePoint", (a) => cps([a[0]]));
  def("fromCodePoints", (a) => { if (!Array.isArray(a[0])) throw new TypeFault("fromCodePoints of " + show(a[0])); return cps(a[0]); });
}

// STD3.6: `write` sends `v`'s text, `writeLine` the text and a newline; only `stdout` is the program's
// output, a write to `stderr` or `stdin` is dropped from it. `flush` answers nothing.
const ioStreamArg = (a: Val[], what: string): StreamV => {
  if (!(a[0] instanceof StreamV)) throw new Unsupported(what + " on a value that is not `stdout` or `stderr`");
  return a[0];
};
const IO_FNS: Record<string, (a: Val[], c: Interp) => Val> = {
  write: (a, c) => {
    const st = ioStreamArg(a, "write");
    if (a.length !== 2) throw new TypeFault("write takes a stream and one value");
    if (st.fd === 1) c.partial += c.render(a[1]);
    return VOID;
  },
  writeLine: (a, c) => {
    const st = ioStreamArg(a, "writeLine");
    if (a.length !== 2) throw new TypeFault("writeLine takes a stream and one value");
    if (st.fd === 1) { c.out.push(c.partial + c.render(a[1])); c.partial = ""; }
    return VOID;
  },
  flush: (a) => {
    ioStreamArg(a, "flush");
    return VOID;
  },
};
const STD: Record<string, Record<string, (a: Val[], c: Interp) => Val>> = {
  "std:io": IO_FNS,
  "std:array": {
    reverse: (a) => { (a[0] as Val[]).reverse(); return VOID; },
    reversed: (a) => [...(a[0] as Val[])].reverse(),
    concat: (a) => [...(a[0] as Val[]), ...(a[1] as Val[])],
    insert: (a, c) => {
      const xs = a[0] as Val[];
      const i = c.asI32(a[1], "insert index");
      if (i < 0 || i > xs.length) throw new Trap("insert index out of range");
      const k = xs.length ? numKind(xs[0]) : null;
      xs.splice(i, 0, a[2] instanceof Lit ? (k ? litTo(a[2], k) : litDefault(a[2])) : a[2]);
      return VOID;
    },
    indexOf: (a, t) => {
      const from = a.length > 2 ? t.asI32(a[2], "indexOf from") : 0;
      return (a[0] as Val[]).findIndex((x, i) => i >= from && equal(x, a[1]));
    },
    lastIndexOf: (a) => { const xs = a[0] as Val[]; for (let i = xs.length - 1; i >= 0; i--) if (equal(xs[i], a[1])) return i; return -1; },
    includes: (a) => (a[0] as Val[]).some((x) => equal(x, a[1])),
    filled: (a, c) => {
      const n = c.asI32(a[0], "filled count");
      if (n < 0) throw new Trap("filled: negative count");
      return new Array(n).fill(num(a[1]));
    },
  },
  "std:fmt": {
    toString: (a: Val[], c: Interp) => {
      const v = num(a[0]);
      // Its parameter is `i32 | i64 | boolean | f64 | f32`: a float renders at its own width.
      if (v instanceof Flt && v.w === 32) return showF32(v.v);
      if (!(typeof v === "number" || typeof v === "bigint" || typeof v === "boolean" || (v instanceof Flt && v.w === 64))) {
        throw new TypeFault("toString of " + show(v));
      }
      return c.render(v);
    },
  },
};

// The tail statement of a `match` arm: its expression, or a block body's last statement.
function armTail(a: { body: Expr | Stmt[] }): Stmt | null {
  if (Array.isArray(a.body)) return a.body.length ? a.body[a.body.length - 1] : null;
  return { k: "expr", e: a.body };
}
