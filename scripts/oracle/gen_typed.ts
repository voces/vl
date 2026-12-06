// A recursive, type-directed generator of well-typed VL programs, aimed at function values and
// generic instances (soundness-architecture-review-2026-11-30.md §4.5). An expression of a type is
// an introduction of that type or an elimination path from any value in scope whose type contains
// it, so a function value reaches every holder and delivery position by recursion, not by a list.
// Generic functions are written once and spelled declared (`<A>`) or hole (annotations erased).
// The programs carry no expectation; the oracle supplies it.
// Kind: generator
//
//   node scripts/oracle/gen_typed.ts <out-dir> [--seed S] [--count N] [--tags]
// Cell `k` of seed `S` is `gt_s<S>_<k>.vl`; the same (S, k) writes the same bytes. `--tags` also
// writes each cell's productions to `<cell>.tags`, one per line (the coverage report reads them).

import { mkdirSync, writeFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";

// Mulberry32: a seed reproduces every draw, so a seed and an index reproduce a program.
export class Rng {
  private s: number;
  constructor(s: number) { this.s = s; }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n: number): number { return Math.floor(this.next() * n); }
  pick<X>(xs: X[]): X { return xs[this.int(xs.length)]; }
  chance(p: number): boolean { return this.next() < p; }
}

// ---- types ----------------------------------------------------------------------------------

export type Ty =
  | { k: "i32" } | { k: "f64" } | { k: "str" } | { k: "bool" }
  | { k: "list"; e: Ty } | { k: "map"; v: Ty } | { k: "rec"; name: string | null; fs: [string, Ty][]; nom?: boolean }
  | { k: "fn"; ps: Ty[]; r: Ty } | { k: "opt"; t: Ty } | { k: "var"; n: string } | { k: "union"; ts: Ty[] };

const I32: Ty = { k: "i32" }, F64: Ty = { k: "f64" }, STR: Ty = { k: "str" }, BOOL: Ty = { k: "bool" };

export function tyEq(a: Ty, b: Ty): boolean {
  if (a.k !== b.k) return false;
  switch (a.k) {
    case "i32": case "f64": case "str": case "bool": return true;
    case "list": return tyEq(a.e, (b as typeof a).e);
    case "map": return tyEq(a.v, (b as typeof a).v);
    case "opt": return tyEq(a.t, (b as typeof a).t);
    case "var": return a.n === (b as typeof a).n;
    case "union": return a.ts.length === (b as typeof a).ts.length && a.ts.every((t, i) => tyEq(t, (b as typeof a).ts[i]));
    case "rec": {
      // A nominal record (`type N = new { … }`) is its name; any other is its fields.
      if (a.nom || (b as typeof a).nom) return a.name === (b as typeof a).name;
      const fs = (b as typeof a).fs;
      return a.fs.length === fs.length && a.fs.every(([n, t], i) => fs[i][0] === n && tyEq(t, fs[i][1]));
    }
    case "fn": {
      const o = b as typeof a;
      return a.ps.length === o.ps.length && a.ps.every((p, i) => tyEq(p, o.ps[i])) && tyEq(a.r, o.r);
    }
  }
}

// Whether a value of record `from` may be delivered where `to` is stated: width conformance, every
// field `to` names present at its type (never for a nominal record).
export function wider(from: Ty, to: Ty): boolean {
  if (from.k !== "rec" || to.k !== "rec" || from.nom || to.nom || from.fs.length <= to.fs.length) return false;
  return to.fs.every(([n, t]) => from.fs.some(([m, u]) => m === n && tyEq(t, u)));
}

export function hasVar(t: Ty): boolean {
  switch (t.k) {
    case "i32": case "f64": case "str": case "bool": return false;
    case "var": return true;
    case "union": return false;
    case "list": return hasVar(t.e);
    case "map": return hasVar(t.v);
    case "opt": return hasVar(t.t);
    case "rec": return t.fs.some(([, f]) => hasVar(f));
    case "fn": return t.ps.some(hasVar) || hasVar(t.r);
  }
}

function hasFn(t: Ty): boolean {
  switch (t.k) {
    case "i32": case "f64": case "str": case "bool": case "var": case "union": return false;
    case "fn": return true;
    case "list": return hasFn(t.e);
    case "map": return hasFn(t.v);
    case "opt": return hasFn(t.t);
    case "rec": return t.fs.some(([, f]) => hasFn(f));
  }
}

// The spelling of a type. A function or union inside a list, union or result is parenthesised.
export function tyStr(t: Ty): string {
  const inner = (u: Ty) => (u.k === "fn" || u.k === "opt" || u.k === "union" ? `(${tyStr(u)})` : tyStr(u));
  switch (t.k) {
    case "i32": return "i32";
    case "f64": return "f64";
    case "str": return "string";
    case "bool": return "boolean";
    case "var": return t.n;
    case "union": return t.ts.map(inner).join(" | ");
    case "list": return `${inner(t.e)}[]`;
    case "map": return `{[string]: ${tyStr(t.v)}}`;
    case "opt": return `${t.t.k === "fn" ? `(${tyStr(t.t)})` : tyStr(t.t)} | null`;
    case "rec": return t.name ?? `{ ${t.fs.map(([n, f]) => `${n}: ${tyStr(f)}`).join(", ")} }`;
    case "fn": return `(${t.ps.map((p, i) => `p${i}: ${tyStr(p)}`).join(", ")}) => ${inner(t.r)}`;
  }
}

function subst(t: Ty, s: Map<string, Ty>): Ty {
  if (!hasVar(t)) return t;
  switch (t.k) {
    case "i32": case "f64": case "str": case "bool": return t;
    case "var": return s.get(t.n) ?? t;
    case "union": return t;
    case "list": return { k: "list", e: subst(t.e, s) };
    case "map": return { k: "map", v: subst(t.v, s) };
    case "opt": return { k: "opt", t: subst(t.t, s) };
    case "rec": return { k: "rec", name: null, fs: t.fs.map(([n, f]) => [n, subst(f, s)] as [string, Ty]) };
    case "fn": return { k: "fn", ps: t.ps.map((p) => subst(p, s)), r: subst(t.r, s) };
  }
}

// Binds the generic's variables in `pat` so it equals `t`; false when they cannot agree.
function unify(pat: Ty, t: Ty, vars: Set<string>, s: Map<string, Ty>): boolean {
  if (pat.k === "var" && vars.has(pat.n)) {
    const b = s.get(pat.n);
    if (b) return tyEq(b, t);
    s.set(pat.n, t);
    return true;
  }
  if (pat.k !== t.k) return false;
  switch (pat.k) {
    case "i32": case "f64": case "str": case "bool": return true;
    case "var": return pat.n === (t as typeof pat).n;
    case "union": return tyEq(pat, t);
    case "list": return unify(pat.e, (t as typeof pat).e, vars, s);
    case "map": return unify(pat.v, (t as typeof pat).v, vars, s);
    case "opt": return unify(pat.t, (t as typeof pat).t, vars, s);
    case "rec": {
      const fs = (t as typeof pat).fs;
      return pat.fs.length === fs.length && pat.fs.every(([n, f], i) => fs[i][0] === n && unify(f, fs[i][1], vars, s));
    }
    case "fn": {
      const o = t as typeof pat;
      return pat.ps.length === o.ps.length && pat.ps.every((p, i) => unify(p, o.ps[i], vars, s)) && unify(pat.r, o.r, vars, s);
    }
  }
}

// ---- the tree the minimiser edits -----------------------------------------------------------

// An expression keeps its type and the smallest expression of that type in its scope, so the
// minimiser can replace it and stay well-typed. A statement is deletable unless it declares a name.
export type Node = string | Ex | Blk;
export interface Ex { kind: "e"; ty: Ty; parts: Node[]; leaf: string | null }
// A declaration also carries its annotation's text (`ann`) and name, so an ablation can write or
// erase the annotation and swap `let` for `const`.
// `pann`: an erased parameter's part index and its annotated spelling, so an ablation can restore it.
export interface St { kind: "s"; parts: Node[]; alt?: Node[]; useAlt?: boolean; tag?: string; ann?: string; name?: string; pann?: { at: number; ann: string }[] }
export interface Blk { kind: "b"; stmts: St[] }

const ex = (ty: Ty, parts: Node[], leaf: string | null): Ex => ({ kind: "e", ty, parts, leaf });
const st = (...parts: Node[]): St => ({ kind: "s", parts });
// A return is never deleted: a body without one is a different program, not a smaller one.
const ret = (e: Ex): St => ({ kind: "s", parts: ["return ", e], tag: "return" });

export function render(n: Node | St, ind = ""): string {
  if (typeof n === "string") return n;
  if (n.kind === "e") return n.parts.map((p) => render(p, ind)).join("");
  if (n.kind === "s") return (n.useAlt && n.alt ? n.alt : n.parts).map((p) => render(p, ind)).join("");
  if (n.stmts.length === 0) return "{}";
  return "{\n" + n.stmts.map((s) => ind + "  " + render(s, ind + "  ")).join("\n") + "\n" + ind + "}";
}
export function renderProgram(top: Blk): string {
  return top.stmts.map((s) => render(s, "")).join("\n") + "\n";
}

// ---- scopes ---------------------------------------------------------------------------------

interface Var { name: string; ty: Ty; mut: boolean }
// `pushy`: the function grows a list its caller handed it, itself or through a callee, so it is
// never called where a loop or a closure could be walking that list.
// `num`: a hole function whose one type variable stands for i32, f64 or string, the types `+`
// takes; it has no declared spelling.
// `bare`: the parameters an erasure left unannotated (proposal `gen-erase`); their arguments type
// themselves, as a hole function's do.
interface TopFn { name: string; vars: string[]; ps: Ty[]; r: Ty; hole: boolean; pushy: boolean; num?: Ty[]; bare?: boolean[] }
const NUM: Ty[] = [I32, F64, STR];
const ARITH: Ty[] = [I32, F64];
const numOk = (f: TopFn, s: Map<string, Ty>) => !f.num || f.vars.every((v) => !s.has(v) || f.num!.some((n) => tyEq(n, s.get(v)!)));
interface Scope {
  vars: Var[];
  fns: TopFn[];
  // The type variables in scope: a generic body's. Annotations naming one are not written, so the
  // body is legal in both of its spellings.
  tvars: string[];
  // Inside a `for` body: no push and no effect call, so no loop can grow the list it walks.
  inLoop: boolean;
  frame: string;
  // Inside a lambda: a call reaches only an immutable binding, a parameter or a named function,
  // so no closure can reach itself through a cell written after it was made.
  inLambda: boolean;
  // The lists this frame made itself; only they may grow, so no callee grows a list its caller walks.
  owned: Set<string>;
  // The parameters of the top-level function being written, and whether it has grown one.
  fnCtx: { params: Set<string>; pushy: boolean } | null;
  // Type variables `+` applies to (a numeric hole function's body); `arith` also allows literals
  // and negation (the variable is i32 or f64 only).
  numVars?: Set<string>;
  arith?: boolean;
  // How many effect closures enclose this scope, and the innermost one's id.
  closures?: number;
  closureId?: string;
  // The frame's final print reads these bindings; a value bound in a nested block is never read.
  nested?: boolean;
}
const child = (s: Scope, over: Partial<Scope> = {}): Scope => ({ ...s, vars: [...s.vars], ...over });

class NoGen extends Error {}

const FIELDS = ["a", "b", "c"];
const KEYS = ["k0", "k1"];

export class Gen {
  r: Rng;
  // One erasure stream per class (`gen-erase`): a class's decisions draw only from its own, so a new
  // class moves neither the structure nor another class's decisions.
  private ers = new Map<string, Rng>();
  private seed: number;
  // The functions P1 left a parameter unannotated in, to tag those no call reaches.
  p1Fns: string[] = [];
  n = 0;
  tags = new Set<string>();
  recs: { name: string; ty: Ty }[] = [];
  // The width family `P` < `W` < `C` (each adds a field) and the nominal `N`, when the program
  // declares them.
  fam: { P: Ty; W: Ty; C: Ty; N: Ty } | null = null;
  constructor(seed: number) { this.r = new Rng(seed); this.seed = seed; }
  erOf(cls: string): Rng {
    let g = this.ers.get(cls);
    if (!g) {
      let h = 0;
      for (const c of cls) h = (h * 31 + c.charCodeAt(0)) | 0;
      g = new Rng((this.seed ^ 0x5bd1e995 ^ h) | 0);
      this.ers.set(cls, g);
    }
    return g;
  }
  fresh(p: string): string { return `${p}${this.n++}`; }
  tag(t: string) { this.tags.add(t); }

  // A random type of depth at most `d`, over the scope's type variables.
  ty(sc: Scope, d: number, base = true): Ty {
    const leaves: Ty[] = [I32, I32, STR, F64, BOOL, ...sc.tvars.map((n) => ({ k: "var", n }) as Ty)];
    if (this.fam) leaves.push(this.fam.P, this.fam.W, this.fam.C, this.fam.N);
    if (d <= 0 || (base && this.r.chance(0.4))) return this.r.pick(leaves);
    switch (this.r.int(7)) {
      case 6: {
        if (this.fam && this.r.chance(0.4)) {
          // A width union (`P | W`, which a `C` reaches by its first conforming arm) or a nominal one.
          if (this.r.chance(0.6)) { this.tag("union:width"); return { k: "union", ts: [this.fam.P, this.fam.W] }; }
          this.tag("union:nominal");
          return { k: "union", ts: [this.fam.N, STR] };
        }
        const pool: Ty[] = [I32, STR, F64, BOOL, { k: "list", e: I32 }, { k: "list", e: STR }];
        const a = this.r.int(pool.length);
        const b = (a + 1 + this.r.int(pool.length - 1)) % pool.length;
        const ts = [pool[a], pool[b]];
        if (this.r.chance(0.3)) ts.push(pool.find((x) => !ts.includes(x))!);
        return { k: "union", ts };
      }
      case 0: return { k: "list", e: this.ty(sc, d - 1) };
      case 1: return { k: "map", v: this.ty(sc, d - 1) };
      case 2: {
        const n = 1 + this.r.int(2);
        const t: Ty = { k: "rec", name: null, fs: FIELDS.slice(0, n).map((f) => [f, this.ty(sc, d - 1)] as [string, Ty]) };
        if (!hasVar(t) && this.r.chance(0.3)) {
          const old = this.recs.find((x) => tyEq(x.ty, t));
          if (old) return { ...t, name: old.name } as Ty;
          const name = `R${this.recs.length}`;
          this.recs.push({ name, ty: t });
          return { ...t, name } as Ty;
        }
        return t;
      }
      case 3: {
        const t = this.ty(sc, d - 1);
        return { k: "opt", t: t.k === "opt" || t.k === "union" ? I32 : t };
      }
      default: {
        const ps = Array.from({ length: this.r.int(2) + (this.r.chance(0.8) ? 1 : 0) }, () => this.ty(sc, d - 1));
        return { k: "fn", ps: ps.length ? ps : [I32], r: this.ty(sc, d - 1) };
      }
    }
  }
  // A function-holding type, the generator's aim.
  fnTy(sc: Scope, d: number): Ty {
    // Often an instance of a declared generic's signature, so the generic can be the value held.
    // Or a closed function's own signature, so a binding can be re-pointed between named functions.
    const gs = sc.fns.filter((x) => x.vars.length);
    const cs = sc.fns.filter((x) => !x.vars.length);
    const roll = this.r.next();
    const f: Ty = gs.length && roll < 0.35
      ? (() => { const g = this.r.pick(gs); return subst({ k: "fn", ps: g.ps, r: g.r }, new Map(g.vars.map((v) => [v, this.inst(g, sc)]))); })()
      : cs.length && roll < 0.6
      ? (() => { const c = this.r.pick(cs); return { k: "fn", ps: c.ps, r: c.r } as Ty; })()
      : { k: "fn", ps: [this.ty(sc, 0)], r: this.ty(sc, d > 1 ? 1 : 0) };
    switch (this.r.int(6)) {
      case 0: return { k: "list", e: f };
      case 1: return { k: "map", v: f };
      case 2: return { k: "rec", name: null, fs: [["a", f], ["b", this.r.chance(0.5) ? f : this.ty(sc, 0)]] };
      case 3: return { k: "opt", t: f };
      default: return f;
    }
  }

  lit(t: Ty): string {
    switch (t.k) {
      case "i32": return this.r.pick(["0", "1", "2", "7", "-3", "100"]);
      case "f64": return this.r.pick(["1.5", "-0.25", "2.0"]);
      case "str": return this.r.pick(['"a"', '"bc"', '""']);
      case "bool": return this.r.pick(["true", "false"]);
      default: throw new NoGen();
    }
  }

  // ---- expressions ----

  // `expect`: the context states the type (an annotated binding, a declared parameter, a typed
  // slot), so an empty literal (`[]`, `Map()`, `null`) is legal there.
  expr(sc: Scope, t: Ty, fuel: number, expect: boolean): Ex {
    for (let tries = 0; tries < 12; tries++) {
      try {
        const roll = this.r.next();
        if (fuel <= 0 || roll < 0.15) return this.leaf(sc, t, expect);
        if (roll < 0.5) return this.path(sc, t, fuel, expect);
        if (roll < 0.7) return this.intro(sc, t, fuel, expect);
        if (roll < 0.88) return this.call(sc, t, fuel);
        return this.join(sc, t, fuel, expect);
      } catch (e) {
        if (!(e instanceof NoGen)) throw e;
      }
    }
    return this.leaf(sc, t, expect);
  }

  // The smallest expression of `t`: a literal, an empty container where the context types it,
  // a variable, or a lambda returning a leaf.
  leafStr(sc: Scope, t: Ty, expect: boolean): string {
    const v = sc.vars.filter((x) => tyEq(x.ty, t));
    switch (t.k) {
      case "i32": case "f64": case "str": case "bool": return this.lit(t);
      case "var": if (v.length) return v[0].name; throw new NoGen();
      case "union":
        // An empty list into a union holding two lists has no type (coordinator ruling 2026-12-04),
        // so a list member is filled with one element there.
        if (expect) {
          const m = t.ts[0];
          return m.k === "list" && t.ts.filter((x) => x.k === "list").length > 1 ? `[${this.leafStr(sc, m.e, false)}]` : this.leafStr(sc, m, true);
        }
        if (v.length) return v[0].name;
        throw new NoGen();
      case "list":
        if (expect) return "[]";
        if (v.length) return v[0].name;
        return `[${this.leafStr(sc, t.e, false)}]`;
      case "map":
        if (expect) return "Map()";
        if (v.length) return v[0].name;
        throw new NoGen();
      case "opt":
        if (expect) return "null";
        if (v.length) return v[0].name;
        throw new NoGen();
      case "rec": {
        if (t.nom) { this.tag("itype:nom"); return v.length && this.r.chance(0.5) ? v[0].name : `mkN(${this.lit(I32)})`; }
        if (v.length && !expect) return v[0].name;
        // A literal is built at the shape it flows into, so only a binding is ever wider (path).
        return `{ ${t.fs.map(([n, f]) => `${n}: ${this.leafStr(sc, f, expect)}`).join(", ")} }`;
      }
      case "fn": {
        if (v.length) return v[0].name;
        if (t.ps.some(hasVar)) throw new NoGen();
        const inner = child(sc);
        const ps = t.ps.map((p) => { const n = this.fresh("q"); inner.vars.push({ name: n, ty: p, mut: false }); return `${n}: ${tyStr(p)}`; });
        const body = this.leafStr(inner, t.r, false);
        return `((${ps.join(", ")}) => ${body})`;
      }
    }
  }
  leaf(sc: Scope, t: Ty, expect: boolean): Ex {
    const s = this.leafStr(sc, t, expect);
    return ex(t, [s], s);
  }
  // A leaf for the minimiser, or null where none exists without the context.
  leafOr(sc: Scope, t: Ty): string | null {
    try { return this.leafStr(sc, t, false); } catch (e) { if (e instanceof NoGen) return null; throw e; }
  }

  // An introduction of `t`.
  intro(sc: Scope, t: Ty, fuel: number, expect: boolean): Ex {
    const lf = this.leafOr(sc, t);
    switch (t.k) {
      case "i32": {
        const a = this.expr(sc, I32, fuel - 1, false), b = this.expr(sc, I32, fuel - 1, false);
        return ex(t, ["(", a, this.r.pick([" + ", " - ", " * "]), b, ")"], lf);
      }
      case "f64": return ex(t, ["(", this.expr(sc, F64, fuel - 1, false), " + ", this.expr(sc, F64, fuel - 1, false), ")"], lf);
      case "str": return ex(t, ["(", this.expr(sc, STR, fuel - 1, false), " + ", this.expr(sc, STR, fuel - 1, false), ")"], lf);
      case "bool": {
        // A type test, on a value whose type a test can split: a type variable, a list of one, or a union.
        const tested = sc.vars.filter((v) => v.ty.k === "var" || v.ty.k === "union" || (v.ty.k === "list" && v.ty.e.k === "var"));
        if (tested.length && this.r.chance(0.6)) {
          const v = this.r.pick(tested);
          const opts: Ty[] = v.ty.k === "union" ? v.ty.ts
            : v.ty.k === "list" ? [{ k: "list", e: I32 }, { k: "list", e: STR }, { k: "list", e: F64 }]
            : [I32, STR, F64, { k: "list", e: I32 }, { k: "list", e: STR }];
          this.tag(v.ty.k === "union" ? "test:is-union" : "test:is-var");
          return ex(t, [`(${v.name} is ${tyStr(this.r.pick(opts))})`], lf);
        }
        return ex(t, ["(", this.expr(sc, I32, fuel - 1, false), this.r.pick([" > ", " == "]), this.expr(sc, I32, fuel - 1, false), ")"], lf);
      }
      case "var": {
        if (!sc.numVars?.has(t.n)) throw new NoGen();
        const a = this.expr(sc, t, fuel - 1, false);
        if (sc.arith) {
          // A literal beside the variable: the type it takes is the instance's (gen_inst's glitw).
          switch (this.r.int(4)) {
            case 0: this.tag("num:literal-list"); return ex(t, ["[", a, ", 7][0]"], lf);
            case 1: this.tag("num:negated-list"); return ex(t, ["-[", a, ", 7][0]"], lf);
            case 2: return ex(t, ["(", a, " + 1)"], lf);
          }
        }
        return ex(t, ["(", a, " + ", this.expr(sc, t, fuel - 1, false), ")"], lf);
      }
      case "union": {
        if (!expect) throw new NoGen();
        this.tag("deliver:union");
        const m = this.r.pick(t.ts);
        const held = sc.vars.filter((v) => tyEq(v.ty, m));
        // Two list members: the member's own type is not stated by the union, so no empty literal.
        const listy = m.k === "list" && t.ts.filter((x) => x.k === "list").length > 1;
        const inner = held.length && this.r.chance(0.4) ? ex(m, [this.r.pick(held).name], null) : this.expr(sc, m, fuel - 1, !listy);
        // A value already bound at its own type, delivered into the union (gen_inst's redeliver).
        if (/^[a-z]\d+$/.test(render(inner))) this.tag("deliver:union-redeliver");
        return ex(t, [inner], lf);
      }
      case "list": {
        if (expect && this.r.chance(0.2)) { this.tag("empty:list"); return ex(t, ["[]"], "[]"); }
        const n = 1 + this.r.int(2);
        const parts: Node[] = ["["];
        for (let i = 0; i < n; i++) parts.push(...(i ? [", "] : []), this.expr(sc, t.e, fuel - 1, expect));
        if (hasFn(t.e)) this.tag("holder:elem");
        return ex(t, [...parts, "]"], lf);
      }
      case "map": if (expect) { this.tag("empty:map"); return ex(t, ["Map()"], "Map()"); } throw new NoGen();
      case "opt":
        // Without a stated type a value of `T` binds as `T`, not `T | null`.
        if (!expect) throw new NoGen();
        if (this.r.chance(0.3)) return ex(t, ["null"], "null");
        if (hasFn(t.t)) this.tag("holder:opt");
        return ex(t, [this.expr(sc, t.t, fuel - 1, expect)], lf);
      case "rec": {
        if (t.nom) { this.tag("itype:nom"); return ex(t, ["mkN(", this.expr(sc, I32, fuel - 1, false), ")"], lf); }
        const parts: Node[] = ["{ "];
        t.fs.forEach(([n, f], i) => parts.push(...(i ? [", "] : []), `${n}: `, this.expr(sc, f, fuel - 1, expect)));
        if (t.fs.some(([, f]) => hasFn(f))) this.tag("holder:field");
        return ex(t, [...parts, " }"], lf);
      }
      case "fn": return this.lambda(sc, t, fuel, expect);
    }
  }

  // A lambda of `t`: an expression body, or a block body that may write what it captures. Its
  // parameters may be unannotated, typed by the destination (`expect`) or else by the body and uses.
  lambda(sc: Scope, t: Ty & { k: "fn" }, fuel: number, expect: boolean): Ex {
    if (t.ps.some(hasVar)) throw new NoGen();
    const inner = child(sc, { inLoop: false, inLambda: true, owned: new Set() });
    const outer = new Set(sc.vars.map((v) => v.name));
    const bare = t.ps.length > 0 && this.r.chance(expect ? 0.35 : 0.15);
    if (bare) this.tag(expect ? "fn:lambda-bare-ctx" : "fn:lambda-bare");
    const ps = t.ps.map((p) => { const n = this.fresh("p"); inner.vars.push({ name: n, ty: p, mut: false }); return bare ? n : `${n}: ${tyStr(p)}`; });
    let parts: Node[];
    if (this.r.chance(0.35) && fuel > 1) {
      const body = this.block(inner, 1 + this.r.int(2), fuel - 1);
      body.stmts.push(ret(this.expr(inner, t.r, fuel - 1, false)));
      parts = [`(${ps.join(", ")}) => `, body];
      this.tag("fn:lambda-block");
    } else {
      parts = [`(${ps.join(", ")}) => `, this.expr(inner, t.r, fuel - 1, false)];
      this.tag("fn:lambda");
    }
    const text = render(ex(t, parts, null));
    if ([...outer].some((v) => new RegExp(`\\b${v}\\b`).test(text))) this.tag(sc.frame === "top" ? "fn:capture" : "fn:encl");
    return ex(t, parts, this.leafOr(sc, t));
  }

  // An elimination path to `t` from a value in scope, of one to three steps: a field, a guarded
  // element, a map entry with its fallback, a call, or a null fallback.
  path(sc: Scope, t: Ty, fuel: number, sub = false): Ex {
    // `sub`: the slot states its type, so a wider record of it may fill it.
    const fits = (u: Ty) => tyEq(u, t) || (sub && wider(u, t));
    type P = { parts: Node[]; ty: Ty; pure: boolean; steps: string[]; mut?: boolean; hole?: boolean; bare?: boolean[]; src?: P };
    let frontier: P[] = sc.vars.map((v) => ({ parts: [v.name], ty: v.ty, pure: true, steps: [], mut: v.mut }));
    for (const f of this.callable(sc)) if (f.vars.length === 0) frontier.push({ parts: [f.name], ty: { k: "fn", ps: f.ps, r: f.r }, pure: true, steps: ["named"], mut: false, hole: f.hole, bare: f.bare });
    const hits: P[] = frontier.filter((p) => fits(p.ty) && p.parts.length === 1 && !p.steps.length);
    // A generic function named as a value, instanced at the slot's function type.
    if (t.k === "fn" && !hasVar(t)) {
      for (const f of sc.fns.filter((x) => x.vars.length && !this.calling.has(x.name))) {
        const s = new Map<string, Ty>();
        if (unify({ k: "fn", ps: f.ps, r: f.r }, t, new Set(f.vars), s) && f.vars.every((v) => s.has(v)) && numOk(f, s)) {
          hits.push({ parts: [f.name], ty: t, pure: true, steps: [f.hole ? "hole-generic-value" : "generic-value"], mut: false });
        }
      }
    }
    for (let depth = 0; depth < 3; depth++) {
      const next: P[] = [];
      for (const p of frontier) {
        const at = p.ty;
        if (at.k === "rec") for (const [n, f] of at.fs) next.push({ ...p, parts: [...p.parts, `.${n}`], ty: f, steps: [...p.steps, "field"] });
        if (at.k === "list" && p.pure) next.push({ parts: ["_ELEM_"], ty: at.e, pure: false, steps: [...p.steps, "index"], ...{ src: p } } as P);
        if (at.k === "map") next.push({ parts: ["_MAP_"], ty: at.v, pure: false, steps: [...p.steps, "map"], ...{ src: p } } as P);
        if (at.k === "opt") next.push({ parts: ["_OPT_"], ty: at.t, pure: false, steps: [...p.steps, "nullable"], ...{ src: p } } as P);
        const callable = !sc.inLambda || (!p.mut && (p.steps.length === 0 || (p.steps.length === 1 && p.steps[0] === "named")));
        if (at.k === "fn" && !at.ps.some(hasVar) && callable) next.push({ parts: ["_CALL_"], ty: at.r, pure: false, steps: [...p.steps, "call"], ...{ src: p } } as P);
      }
      frontier = next;
      hits.push(...next.filter((p) => fits(p.ty)));
    }
    if (!hits.length) throw new NoGen();
    const pick = this.r.pick(hits);
    const lf = this.leafOr(sc, t);
    const build = (p: P): Node[] => {
      const src = (p as P & { src?: P }).src;
      if (!src) return p.parts.map((x) => x);
      const head = p.parts[0];
      const rest = p.parts.slice(1);
      const s = build(src);
      const srcTy = src.ty;
      let core: Node[];
      if (head === "_ELEM_") {
        const sx = render(ex(srcTy, s, null));
        core = [`(if ${sx}.length > 0 { ${sx}[0] } else { `, this.expr(sc, (srcTy as { e: Ty }).e, fuel - 1, true), " })"];
      } else if (head === "_MAP_") {
        core = ["(", ...s, `["${this.r.pick(KEYS)}"] ?? `, this.expr(sc, (srcTy as { v: Ty }).v, fuel - 1, true), ")"];
      } else if (head === "_OPT_") {
        core = ["(", ...s, " ?? ", this.expr(sc, (srcTy as { t: Ty }).t, fuel - 1, true), ")"];
      } else {
        const f = srcTy as Ty & { k: "fn" };
        const args: Node[] = [];
        // A hole function's parameter states no type, so its argument cannot be an empty literal.
        f.ps.forEach((pt, i) => args.push(...(i ? [", "] : []), ((src as P).bare?.[i] ? this.holeValueAt(sc, pt) : null) ?? this.expr(sc, pt, fuel - 1, !((src as P).hole || (src as P).bare?.[i]))));
        const callee = s.length === 1 && typeof s[0] === "string" && /^[\w.]+$/.test(s[0]) ? s : ["(", ...s, ")"];
        core = [...callee, "(", ...args, ")"];
      }
      return [...core, ...rest];
    };
    for (const s of pick.steps) this.tag(`delivery:${s}`);
    if (!tyEq(pick.ty, t)) this.tag((pick.ty as { fs: unknown[] }).fs.length === 3 ? "itype:wider" : "itype:wide");
    // The binding the path starts from: a parameter called through is a handed holder's call.
    let root: P = pick;
    while ((root as P & { src?: P }).src) root = (root as P & { src?: P }).src!;
    const rootName = typeof root.parts[0] === "string" ? root.parts[0] : "";
    if (pick.steps.includes("call") && sc.fnCtx?.params.has(rootName)) this.tag("delivery:hcall");
    const fieldCalls = pick.steps.filter((x, i) => x === "field" && pick.steps[i + 1] === "call").length;
    if (fieldCalls && sc.vars.some((v) => v.name === rootName && v.ty.k === "rec" && v.ty.fs.filter(([, f]) => f.k === "fn").length >= 2)) this.tag("delivery:fields2");
    const head = pick.parts[0];
    if (typeof head === "string" && sc.fnCtx && sc.fns.some((f) => f.pushy && f.name === head)) sc.fnCtx.pushy = true;
    return ex(t, build(pick), lf);
  }

  // A type to instance `f`'s variable at.
  inst(f: TopFn, sc: Scope): Ty {
    return f.num ? this.r.pick(f.num) : this.ty({ ...sc, tvars: [] }, 1);
  }

  // A named function that is a value of `t`: a closed one at its own signature, a generic at an
  // instance of its own. Null when none is.
  named(sc: Scope, t: Ty): string | null {
    if (t.k !== "fn" || hasVar(t)) return null;
    const ns = this.callable(sc).filter((f) => !this.calling.has(f.name)).filter((f) => {
      if (!f.vars.length) return tyEq({ k: "fn", ps: f.ps, r: f.r }, t);
      const m = new Map<string, Ty>();
      return unify({ k: "fn", ps: f.ps, r: f.r }, t, new Set(f.vars), m) && f.vars.every((v) => m.has(v)) && numOk(f, m);
    });
    return ns.length ? this.r.pick(ns).name : null;
  }

  // The top-level functions callable here: a pushy one only outside loops and closures, and a call
  // of one makes the function being written pushy too.
  // The parameter P1 retypes in `ps` (in place) as an instance of a hole function in scope, or -1.
  p1Param(sc: Scope, ps: Ty[]): number {
    const holes = sc.fns.filter((f) => f.hole && f.vars.length && !this.calling.has(f.name));
    if (!holes.length || !this.erOf("p1").chance(0.3)) return -1;
    const f = holes[this.erOf("p1").int(holes.length)];
    const leaves = [I32, F64, STR, BOOL];
    const s = new Map(f.vars.map((v) => { const ok = f.num ?? leaves; return [v, ok[this.erOf("p1").int(ok.length)]] as [string, Ty]; }));
    const at = subst({ k: "fn", ps: f.ps, r: f.r }, s);
    if (hasVar(at)) return -1;
    const i = this.erOf("p1").int(ps.length);
    ps[i] = at;
    this.tag("erase:p1-retyped");
    return i;
  }

  // Erasure P1's argument: a hole function named as a value at `t`, so the call fixes its instance
  // through an unannotated parameter. Null when none unifies or the erasure stream declines.
  holeValueAt(sc: Scope, t: Ty): Ex | null {
    if (t.k !== "fn" || hasVar(t) || !this.erOf("p1").chance(0.7)) return null;
    const fits = sc.fns.filter((f) => {
      if (!f.hole || !f.vars.length || this.calling.has(f.name)) return false;
      const s = new Map<string, Ty>();
      return unify({ k: "fn", ps: f.ps, r: f.r }, t, new Set(f.vars), s) && f.vars.every((v) => s.has(v)) && numOk(f, s);
    });
    if (!fits.length) return null;
    this.tag("erase:p1-hole-arg");
    return ex(t, [fits[this.erOf("p1").int(fits.length)].name], null);
  }

  callable(sc: Scope): TopFn[] {
    return sc.fns.filter((f) => !f.pushy || (!sc.inLoop && !sc.inLambda));
  }

  // A call of a top-level function whose result unifies with `t`; a generic one is instanced there.
  call(sc: Scope, t: Ty, fuel: number): Ex {
    const cands = this.callable(sc).filter((f) => { const m = new Map<string, Ty>(); return unify(f.r, t, new Set(f.vars), m) && numOk(f, m); });
    if (!cands.length) throw new NoGen();
    const f = this.r.pick(cands);
    if (f.pushy && sc.fnCtx) sc.fnCtx.pushy = true;
    const s = new Map<string, Ty>();
    unify(f.r, t, new Set(f.vars), s);
    for (const v of f.vars) if (!s.has(v)) s.set(v, f.num ? this.inst(f, sc) : this.ty(sc, 1));
    const args: Node[] = [];
    const had = this.calling.has(f.name);
    if (f.vars.length) this.calling.add(f.name);
    try {
    f.ps.forEach((p, i) => {
      const pt = subst(p, s);
      const loose = f.hole || f.vars.length > 0 || !!f.bare?.[i];
      // An unwritten `[]` handed where the parameter states no element: the instance's open list.
      // Its element reads at the read-only default (spec T6.1, D16272), so only an `i32[]` slot.
      const held = f.bare?.[i] ? this.holeValueAt(sc, pt) : null;
      const arg = held ?? (loose && pt.k === "list" && pt.e.k === "i32" && this.r.chance(0.5) ? (this.tag("empty:arg"), ex(pt, ["[]"], "[]")) : this.expr(sc, pt, fuel - 1, !loose));
      args.push(...(i ? [", "] : []), arg);
    });
    } finally {
      if (!had) this.calling.delete(f.name);
    }
    this.tag(f.vars.length ? (f.hole ? "call:hole-generic" : "call:generic") : (f.hole ? "call:hole" : "call:closed"));
    if (f.vars.length) this.instances.push(`${f.name}:${f.vars.map((v) => tyStr(s.get(v)!)).join(",")}`);
    return ex(t, [`${f.name}(`, ...args, ")"], this.leafOr(sc, t));
  }
  instances: string[] = [];
  lastInst: Ty | null = null;
  // The generics whose arguments are being written: none of them is named as a value there (a
  // generic handed to itself binds its variable to a type built from itself).
  calling = new Set<string>();
  // The effect closures each binding is written from (two of them make a `twoclos` write).
  closureWrites = new Map<string, Set<string>>();

  // A valued `if` joining two expressions of `t`.
  join(sc: Scope, t: Ty, fuel: number, expect: boolean): Ex {
    const c = this.expr(sc, BOOL, fuel - 1, false);
    // A join of function values often holds named ones beside a lambda (members of several kinds).
    const nm = (): Ex | null => { const n = this.r.chance(0.5) ? this.named(sc, t) : null; return n ? ex(t, [n], n) : null; };
    const a = nm() ?? this.expr(sc, t, fuel - 1, expect), b = nm() ?? this.expr(sc, t, fuel - 1, expect);
    this.tag("join:if");
    return ex(t, ["(if ", c, " { ", a, " } else { ", b, " })"], this.leafOr(sc, t));
  }

  // ---- statements ----

  // Prints a value of a concrete type `t` read at `x`, deep enough to see a lost write.
  show(sc: Scope, x: string, t: Ty, d = 0): St[] {
    if (hasVar(t)) return [];
    switch (t.k) {
      case "i32": case "f64": case "str": case "bool": return [st(`print(${x})`)];
      case "var": return [];
      case "union": {
        const u = this.fresh("u");
        if (this.r.chance(0.5)) {
          // A `match` over every member, each arm a block (no `_` arm: the members are the union).
          this.tag("test:match");
          const arms: Node[] = t.ts.flatMap((m) => [`  ${tyStr(m)} => `, { kind: "b", stmts: this.show(sc, u, m, d + 1) } as Blk, "\n"]);
          // An annotated `let`, so the scrutinee keeps the union (a `const` narrows to its value).
          return [st(`let ${u}: ${tyStr(t)} = ${x}`), { kind: "s", parts: [`match ${u} {\n`, ...arms.map((a) => a), "}"], tag: "match" }];
        }
        const arms = t.ts.map((m, i) => [`${i ? " else " : ""}if ${u} is ${tyStr(m)} `, { kind: "b", stmts: this.show(sc, u, m, d + 1) } as Blk]).flat();
        return [st(`const ${u} = ${x}`), st(...arms, ` else { print("none") }`)];
      }
      case "list": {
        if (d > 1) return [st(`print(${x}.length)`)];
        const e = this.fresh("e");
        return [st(`print(${x}.length)`), st(`for ${e} in ${x} `, { kind: "b", stmts: this.show(sc, e, t.e, d + 1) })];
      }
      case "map": {
        const out: St[] = [];
        for (const k of KEYS) {
          const v = this.fresh("m");
          out.push(st(`const ${v} = ${x}["${k}"]`), st(`if ${v} != null `, { kind: "b", stmts: this.show(sc, v, t.v, d + 1) }, ` else { print("-") }`));
        }
        return out;
      }
      case "opt": {
        const v = this.fresh("o");
        return [st(`const ${v} = ${x}`), st(`if ${v} != null `, { kind: "b", stmts: this.show(sc, v, t.t, d + 1) }, ` else { print("null") }`)];
      }
      case "rec": return t.fs.flatMap(([n, f]) => this.show(sc, `${x}.${n}`, f, d + 1));
      case "fn": {
        if (d > 2) return [];
        const v = this.fresh("r");
        let args: string[];
        try { args = t.ps.map((p) => this.leafStr(sc, p, true)); } catch (e) { if (e instanceof NoGen) return []; throw e; }
        const call = /^[\w.]+$/.test(x) ? x : `(${x})`;
        return [st(`const ${v} = ${call}(${args.join(", ")})`), ...this.show(sc, v, t.r, d + 1)];
      }
    }
  }

  decl(sc: Scope, fuel: number): St[] {
    // With the width family declared, a binding of a wider member, so a narrower slot can take it.
    const t = this.fam && this.r.chance(0.15) && sc.vars.some((v) => v.ty.k === "rec" && !v.ty.nom && (wider(v.ty, this.fam!.P)))
      ? { k: "union", ts: [this.fam.P, this.fam.W] } as Ty
      : this.fam && this.r.chance(0.3) ? this.r.pick([this.fam.W, this.fam.C, this.fam.P, this.fam.P]) : this.r.chance(0.55) ? this.fnTy(sc, 2) : this.ty(sc, 2);
    const ann = !hasVar(t) && (t.k === "union" || this.r.chance(0.5));
    const mut = this.r.chance(0.5);
    const name = this.fresh("v");
    // A union binding is often filled from a binding of one member's type (gen_inst's redeliver).
    // A record wider than every arm (a `C` into `P | W`) takes its first conforming arm.
    const held = t.k === "union" && ann ? sc.vars.filter((v) => t.ts.some((m) => tyEq(m, v.ty) || wider(v.ty, m))) : [];
    const hv = held.length && this.r.chance(0.5) ? this.r.pick(held) : null;
    if (hv && t.k === "union" && !t.ts.some((m) => tyEq(m, hv.ty))) this.tag("union:width-wider");
    const e = hv ? (this.tag("deliver:union-redeliver"), ex(t, [hv.name], null)) : this.expr(sc, t, fuel, ann);
    sc.vars.push({ name, ty: t, mut });
    sc.owned.add(name);
    if (hasFn(t)) this.tag(sc.frame === "top" ? "holder:modlet" : "holder:local");
    if (hasFn(t) && sc.nested) this.tag("consumer:inert");
    if (!ann) this.tag("bind:inferred");
    const d = st(`${mut ? "let" : "const"} ${name}`, ann ? `: ${tyStr(t)}` : "", " = ", e);
    if (!hasVar(t)) d.ann = `: ${tyStr(t)}`;
    d.name = name;
    d.tag = "decl";
    return [d];
  }

  // A writable place reachable without a call: a variable, then fields.
  places(sc: Scope): { x: string; ty: Ty; root: string }[] {
    const out: { x: string; ty: Ty; root: string }[] = [];
    const walk = (x: string, ty: Ty, root: string, d: number) => {
      out.push({ x, ty, root });
      if (ty.k === "rec" && d < 2) for (const [n, f] of ty.fs) walk(`${x}.${n}`, f, root, d + 1);
    };
    for (const v of sc.vars) walk(v.name, v.ty, v.name, 0);
    return out;
  }

  stmt(sc: Scope, fuel: number, force = -1): St[] {
    const roll = force >= 0 ? force : this.r.int(12);
    const pl = this.places(sc);
    if (roll < 3 || !pl.length) return this.decl(sc, fuel);
    if (roll === 3) {
      const ls = sc.vars.filter((v) => v.mut && !hasVar(v.ty));
      const vs = sc.vars.filter((v) => v.mut);
      // A binding another effect closure writes, when there is one (two closures, one cell).
      const shared = sc.closureId ? vs.filter((x) => [...(this.closureWrites.get(x.name) ?? [])].some((c) => c !== sc.closureId)) : [];
      const v = shared.length && this.r.chance(0.7) ? this.r.pick(shared) : vs.length ? this.r.pick(this.r.chance(0.7) && ls.length ? ls : vs) : null;
      if (!v) return this.decl(sc, fuel);
      this.tag(sc.frame === "lambda" ? "write:closure" : "write:reassign");
      if ((sc.closures ?? 0) >= 2) this.tag("write:nested");
      if (sc.closureId) {
        const ws = this.closureWrites.get(v.name) ?? new Set<string>();
        ws.add(sc.closureId);
        this.closureWrites.set(v.name, ws);
        if (ws.size >= 2) this.tag("write:twoclos");
      }
      // An accumulation: the binding plus a call's result (gen_fnval's accum).
      let rhs: Ex | null = null;
      if ((v.ty.k === "i32" || v.ty.k === "f64" || v.ty.k === "str") && this.r.chance(0.6)) {
        try { rhs = ex(v.ty, [`(${v.name} + `, this.call(sc, v.ty, fuel), ")"], null); } catch (e) { if (!(e instanceof NoGen)) throw e; }
      }
      rhs ??= this.expr(sc, v.ty, fuel, true);
      if (/^\(\w+ [+*-] .*\(/.test(render(rhs)) && render(rhs).startsWith(`(${v.name} `)) this.tag("delivery:accum");
      return [st(`${v.name} = `, rhs)];
    }
    if (roll === 4) {
      // A list this frame made, or one its caller handed it (the caller's view of a handed holder).
      const ls = pl.filter((p) => p.ty.k === "list" && !sc.inLoop && !sc.inLambda && (sc.owned.has(p.root) || (sc.fnCtx?.params.has(p.root) ?? false)));
      if (!ls.length) return this.decl(sc, fuel);
      const p = this.r.pick(ls);
      this.tag(hasFn(p.ty) ? "write:push-fn" : "write:push");
      if (!sc.owned.has(p.root) && sc.fnCtx) { sc.fnCtx.pushy = true; this.tag("write:push-handed"); }
      const el = (p.ty as { e: Ty }).e;
      const nm = this.r.chance(0.4) ? this.named(sc, el) : null;
      const arg = nm ? ex(el, [nm], nm) : this.expr(sc, el, fuel, true);
      const at = render(arg);
      if (hasFn(p.ty)) {
        if (/^[fgh]\d+$/.test(at)) this.tag("write:push-named");
        else if (at.includes("=>")) this.tag(sc.vars.some((x) => new RegExp(`\\b${x.name}\\b`).test(at)) ? "write:push-capture" : "write:push-literal");
      }
      return [st(`${p.x}.push(`, arg, ")")];
    }
    if (roll === 5) {
      const ms = pl.filter((p) => p.ty.k === "map");
      if (!ms.length) return this.decl(sc, fuel);
      const p = this.r.pick(ms);
      this.tag(hasFn(p.ty) ? "write:mapset-fn" : "write:mapset");
      if (sc.fnCtx?.params.has(p.root)) this.tag("delivery:hset");
      return [st(`${p.x}["${this.r.pick(KEYS)}"] = `, this.expr(sc, (p.ty as { v: Ty }).v, fuel, true))];
    }
    if (roll === 6) {
      const fs = pl.filter((p) => p.x.includes("."));
      if (!fs.length) return this.decl(sc, fuel);
      const p = this.r.pick(fs);
      this.tag(hasFn(p.ty) ? "write:field-fn" : "write:field");
      if (sc.fnCtx?.params.has(p.root)) this.tag("delivery:hfield");
      return [st(`${p.x} = `, this.expr(sc, p.ty, fuel, true))];
    }
    if (roll === 7) {
      const ls = pl.filter((p) => p.ty.k === "list");
      if (!ls.length) return this.decl(sc, fuel);
      const p = this.r.pick(ls);
      const e = this.fresh("x");
      const inner = child(sc, { inLoop: true, nested: true });
      inner.vars.push({ name: e, ty: (p.ty as { e: Ty }).e, mut: false });
      this.tag("delivery:forin");
      return [st(`for ${e} in ${p.x} `, this.block(inner, 1 + this.r.int(2), fuel - 1))];
    }
    if (roll === 10) {
      // An element written in place, guarded so the index is in range.
      const ls = pl.filter((p) => p.ty.k === "list");
      if (!ls.length) return this.decl(sc, fuel);
      const p = this.r.pick(ls);
      if (hasFn(p.ty)) this.tag("write:index-fn");
      return [st(`if ${p.x}.length > 0 `, { kind: "b", stmts: [st(`${p.x}[0] = `, this.expr(sc, (p.ty as { e: Ty }).e, fuel, true))] })];
    }
    if (roll === 11) {
      // A map walked by key and value.
      const ms = pl.filter((p) => p.ty.k === "map");
      if (!ms.length) return this.decl(sc, fuel);
      const p = this.r.pick(ms);
      const k = this.fresh("k"), v = this.fresh("y");
      const inner = child(sc, { inLoop: true, nested: true });
      inner.vars.push({ name: k, ty: STR, mut: false }, { name: v, ty: (p.ty as { v: Ty }).v, mut: false });
      this.tag(sc.fnCtx?.params.has(p.root) ? "delivery:hsetd" : "delivery:forin-map");
      const body = this.block(inner, 1, fuel - 1);
      body.stmts.unshift(...this.show(inner, v, (p.ty as { v: Ty }).v, 1));
      return [st(`for ${k}, ${v} in ${p.x} `, body)];
    }
    if (roll === 8 && !sc.inLoop && fuel > 1) {
      // An effect closure: written now, called later, so a write it makes is read after the call.
      const name = this.fresh("w");
      const inner = child(sc, { frame: "lambda", inLoop: false, inLambda: true, owned: new Set(), closures: (sc.closures ?? 0) + 1, closureId: name, nested: true });
      // Its first statement often writes a binding it captures (a closure write; two of them on one
      // binding are gen_fnval's twoclos).
      const body: Blk = { kind: "b", stmts: [] };
      if (this.r.chance(0.6)) {
        try { body.stmts.push(...this.stmt(inner, fuel - 1, 3)); } catch (e) { if (!(e instanceof NoGen)) throw e; }
      }
      body.stmts.push(...this.block(inner, 1 + this.r.int(2), fuel - 1).stmts);
      // A closure inside the closure, writing what the outer one sees (gen_fnval's nested write).
      if (fuel > 2 && this.r.chance(0.35)) {
        try { body.stmts.push(...this.stmt({ ...inner, vars: [...inner.vars] }, 2, 8)); } catch (e) { if (!(e instanceof NoGen)) throw e; }
      }
      sc.vars.push({ name, ty: { k: "fn", ps: [], r: I32 }, mut: false });
      body.stmts.push({ kind: "s", parts: ["return 0"], tag: "return" });
      this.tag("fn:effect-closure");
      return [st(`const ${name} = () => `, body), st(`${name}()`)];
    }
    const c = this.expr(sc, BOOL, 1, false);
    this.tag("stmt:if");
    // Each arm prints its mark, so a test that answers wrongly is seen.
    const mark = this.fresh("");
    const a = this.block(child(sc, { nested: true }), 1, fuel - 1), b = this.block(child(sc, { nested: true }), 1, fuel - 1);
    a.stmts.unshift(st(`print("t${mark}")`));
    b.stmts.unshift(st(`print("e${mark}")`));
    return [st("if ", c, " ", a, " else ", b)];
  }

  block(sc: Scope, n: number, fuel: number): Blk {
    const b: Blk = { kind: "b", stmts: [] };
    for (let i = 0; i < n; i++) {
      // A statement no production can fill (a map of a type variable with no map in scope) is
      // dropped; a declaration it made is undone so later statements never name it.
      const before = sc.vars.length;
      try { b.stmts.push(...this.stmt(sc, fuel)); } catch (e) {
        if (!(e instanceof NoGen)) throw e;
        sc.vars.length = before;
      }
    }
    return b;
  }

  // ---- top-level functions ----

  // A generic function, written once; its statement carries both spellings (`parts` declared,
  // `alt` hole). The body uses no operation specific to its type variable, so both are legal.
  generic(sc: Scope): St {
    const name = this.fresh("g");
    const vars = this.r.chance(0.3) ? ["A", "B"] : ["A"];
    const inner: Scope = child(sc, { tvars: vars, frame: "fn", owned: new Set() });
    const A: Ty = { k: "var", n: "A" };
    const ps: Ty[] = [A];
    for (let i = 0, n = this.r.int(3); i < n; i++) {
      ps.push(this.r.pick<Ty>([
        { k: "fn", ps: [A], r: vars.length > 1 ? { k: "var", n: "B" } : A },
        { k: "fn", ps: [A], r: I32 },
        { k: "list", e: A },
        I32,
        { k: "var", n: vars[vars.length - 1] },
      ]));
    }
    if (vars.length > 1 && !ps.some((p) => JSON.stringify(p).includes('"B"'))) ps.push({ k: "var", n: "B" });
    // A list of the variable beside a `string[]`, joined in the body (gen_inst's gjoin, census C6).
    const gjoin = this.r.chance(0.25);
    if (gjoin) ps.push({ k: "list", e: A }, { k: "list", e: STR });
    const pn = ps.map((p) => { const n = this.fresh("x"); inner.vars.push({ name: n, ty: p, mut: false }); return n; });
    inner.fnCtx = { params: new Set(pn), pushy: false };
    const r: Ty = this.r.pick<Ty>([A, { k: "list", e: A }, { k: "rec", name: null, fs: [["a", A], ["b", I32]] }, { k: "opt", t: A }, ps[ps.length - 1]]);
    const body = this.block(inner, this.r.int(3), 2);
    if (gjoin) {
      const j = this.fresh("j");
      const [xs, ys] = pn.slice(-2);
      this.tag("gen:gjoin");
      body.stmts.push(st(`const ${j} = `, ex({ k: "list", e: A }, ["(if ", this.expr(inner, BOOL, 1, false), ` { ${xs} } else { ${ys} })`], null)), st(`print(${j}.length)`));
    }
    body.stmts.push(ret(this.expr(inner, r, 2, false)));
    const hole = this.r.chance(0.5);
    sc.fns.push({ name, vars, ps, r, hole, pushy: inner.fnCtx!.pushy });
    this.tag(hole ? "fn:hole" : "fn:generic");
    const declared: Node[] = [`function ${name}<${vars.join(", ")}>(${pn.map((n, i) => `${n}: ${tyStr(ps[i])}`).join(", ")}): ${tyStr(r)} `, body];
    const holed: Node[] = [`function ${name}(${pn.join(", ")}) `, body];
    return { kind: "s", parts: declared, alt: holed, useAlt: hole, tag: "generic" };
  }

  // A numeric hole function (`function h(x) { return x + x }`): one variable, used with `+`, called at
  // i32, f64 or string, and as a value at each; the shape a hole function at two signatures takes.
  numeric(sc: Scope): St {
    const name = this.fresh("h");
    const N: Ty = { k: "var", n: "N" };
    const arith = this.r.chance(0.5);
    const inner: Scope = child(sc, { tvars: ["N"], frame: "fn", owned: new Set(), numVars: new Set(["N"]), arith });
    const ps: Ty[] = this.r.chance(0.6) ? [N] : [N, N];
    const pn = ps.map((p) => { const n = this.fresh("x"); inner.vars.push({ name: n, ty: p, mut: false }); return n; });
    inner.fnCtx = { params: new Set(pn), pushy: false };
    const body: Blk = { kind: "b", stmts: [] };
    if (this.r.chance(0.4)) {
      const t = this.fresh("t");
      body.stmts.push(st(`const ${t} = `, this.expr(inner, N, 2, false)));
      inner.vars.push({ name: t, ty: N, mut: false });
    }
    // The result always applies `+`, so the body is legal only at the types `+` takes.
    body.stmts.push(ret(this.intro(inner, N, 2, false)));
    sc.fns.push({ name, vars: ["N"], ps, r: N, hole: true, pushy: false, num: arith ? ARITH : NUM });
    this.tag("fn:hole-numeric");
    const holed: Node[] = [`function ${name}(${pn.join(", ")}) `, body];
    return { kind: "s", parts: holed, tag: "numeric" };
  }

  // A concrete function, annotated or (hole) with its annotations erased.
  closed(sc: Scope): St {
    const name = this.fresh("f");
    const inner: Scope = child(sc, { frame: "fn", owned: new Set() });
    const ps: Ty[] = Array.from({ length: 1 + this.r.int(2) }, () => (this.r.chance(0.5) ? this.fnTy(sc, 1) : this.ty(sc, 1)));
    // Erasure P1, from the erasure stream: one parameter retyped as an instance of a hole function
    // in scope and left unannotated, so a call hands that function as a value and fixes its instance.
    const forced = this.p1Param(sc, ps);
    const pn = ps.map((p) => { const n = this.fresh("x"); inner.vars.push({ name: n, ty: p, mut: false }); return n; });
    inner.fnCtx = { params: new Set(pn), pushy: false };
    const r: Ty = this.r.chance(0.5) ? this.fnTy(sc, 1) : this.ty(sc, 1);
    const body = this.block(inner, this.r.int(3), 2);
    body.stmts.push(ret(this.expr(inner, r, 2, false)));
    const hole = this.r.chance(0.4);
    // Erasure P1: a function-typed parameter left unannotated, typed by its calls' arguments.
    const bare = ps.map((p, i) => i === forced || (!hole && p.k === "fn" && this.erOf("p1").chance(0.5)));
    sc.fns.push({ name, vars: [], ps, r, hole, pushy: inner.fnCtx!.pushy, ...(bare?.some((b) => b) ? { bare } : {}) });
    if (bare?.some((b) => b)) { this.tag("erase:p1"); this.p1Fns.push(name); }
    if (hasFn(r)) this.tag("holder:ret");
    if (ps.some(hasFn)) this.tag("holder:param");
    this.tag(hole ? "fn:hole-closed" : "fn:closed");
    const declared: Node[] = [`function ${name}(`];
    const pann: { at: number; ann: string }[] = [];
    pn.forEach((n, i) => {
      if (i) declared.push(", ");
      if (bare?.[i]) pann.push({ at: declared.length, ann: `${n}: ${tyStr(ps[i])}` });
      declared.push(bare?.[i] ? n : `${n}: ${tyStr(ps[i])}`);
    });
    declared.push(`): ${tyStr(r)} `, body);
    const holed: Node[] = [`function ${name}(${pn.join(", ")}) `, body];
    return { kind: "s", parts: declared, alt: holed, useAlt: hole, tag: "closed", ...(pann.length ? { pann } : {}) };
  }

  program(): Blk {
    const sc: Scope = { vars: [], fns: [], tvars: [], inLoop: false, frame: "top", inLambda: false, owned: new Set(), fnCtx: null };
    if (this.r.chance(0.35)) {
      const P: Ty = { k: "rec", name: "P", fs: [["a", I32]] };
      const W: Ty = { k: "rec", name: "W", fs: [["a", I32], ["b", STR]] };
      const C: Ty = { k: "rec", name: "C", fs: [["a", I32], ["b", STR], ["c", I32]] };
      const N: Ty = { k: "rec", name: "N", fs: [["a", I32]], nom: true };
      this.fam = { P, W, C, N };
      this.recs.push({ name: "P", ty: P }, { name: "W", ty: W }, { name: "C", ty: C }, { name: "N", ty: N });
    }
    const fns: St[] = [];
    const nf = 1 + this.r.int(3);
    for (let i = 0; i < nf; i++) {
      const k = this.r.next();
      try { fns.push(k < 0.25 ? this.numeric(sc) : k < 0.65 ? this.generic(sc) : this.closed(sc)); } catch (e) {
        if (!(e instanceof NoGen)) throw e;
      }
    }
    const frame = this.r.pick(["top", "fn", "fn", "fn2"]);
    const main: Scope = child(sc, { frame: frame === "top" ? "top" : "fn", owned: new Set(), fnCtx: null });
    const body = this.block(main, 3 + this.r.int(4), 3);
    // Every generic is instanced at least twice, at two types where it can be.
    for (const f of sc.fns.filter((x) => x.vars.length)) {
      for (let i = 0; i < 2; i++) {
        // The second instance at the first's types, now and then: one function, one key, two calls.
        const prev = i === 1 && this.r.chance(0.2) ? this.lastInst : null;
        const t = prev ?? subst(f.r, new Map(f.vars.map((v) => [v, f.num ? this.inst(f, main) : this.ty(main, 1)])));
        this.lastInst = t;
        const name = this.fresh("v");
        try { body.stmts.push(st(`const ${name} = `, this.call({ ...main, fns: [f] }, t, 2))); } catch (e) {
          if (!(e instanceof NoGen)) throw e;
          continue;
        }
        main.vars.push({ name, ty: t, mut: false });
      }
    }
    for (const v of main.vars) body.stmts.push(...this.show(main, v.name, v.ty));
    this.tag(`frame:${frame}`);
    const insts = new Map<string, Set<string>>();
    for (const i of this.instances) { const [f, ts] = i.split(":"); insts.set(f, (insts.get(f) ?? new Set()).add(ts)); }
    for (const [, s] of insts) this.tag(`instances:${Math.min(s.size, 3)}`);
    const seen = new Set<string>();
    for (const i of this.instances) { if (seen.has(i)) this.tag("instances:same"); seen.add(i); }
    const types = this.recs.map((r) => st(`type ${r.name} = ${(r.ty as { nom?: boolean }).nom ? "new " : ""}${tyStr({ ...r.ty, name: null } as Ty)}`));
    // A nominal record is built only at its own name.
    if (this.fam) types.push(st("function mkN(a: i32): N {\n  const n: N = { a: a }\n  return n\n}"));
    const out: Blk = { kind: "b", stmts: [...types, ...fns] };
    if (frame === "top") out.stmts.push(...body.stmts);
    // `fn2`: the frame is a hole function called at two types, so everything in it has two instances.
    else if (frame === "fn2") out.stmts.push({ kind: "s", parts: ["function run(k) ", body], tag: "frame" }, { kind: "s", parts: ['run(1)\nrun("k")'], tag: "return" });
    else out.stmts.push({ kind: "s", parts: ["function run() ", body], tag: "frame" }, { kind: "s", parts: ["run()"], tag: "return" });
    return out;
  }
}

// The program of cell `k` of seed `seed`, as its tree, plus the productions it used.
export function generate(seed: number, k: number): { tree: Blk; tags: string[] } {
  const g = new Gen((seed * 1000003 + k * 7919) | 0);
  const tree = g.program();
  // A P1 function no call reaches exercises no inference: tagged apart, so reach does not count it.
  const text = renderProgram(tree);
  if (g.p1Fns.some((f) => !new RegExp(`(?<!function )\\b${f}\\(`).test(text))) g.tag("erase:p1-uncalled");
  return { tree, tags: [...g.tags].sort() };
}

export function cellName(seed: number, k: number): string {
  return `gt_s${seed}_${String(k).padStart(4, "0")}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dir = args[0];
  const flag = (n: string, d: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
  const seed = Number(flag("--seed", "1")), count = Number(flag("--count", "50"));
  if (!dir || !Number.isInteger(seed) || !Number.isInteger(count)) {
    console.error("usage: gen_typed.ts <out-dir> [--seed S] [--count N] [--tags]");
    process.exit(2);
  }
  mkdirSync(dir, { recursive: true });
  for (let k = 0; k < count; k++) {
    const { tree, tags } = generate(seed, k);
    const name = cellName(seed, k);
    writeFileSync(`${dir}/${name}.vl`, `// gen_typed --seed ${seed} --index ${k}\n` + renderProgram(tree));
    if (args.includes("--tags")) writeFileSync(`${dir}/${name}.tags`, tags.join("\n") + "\n");
  }
}
