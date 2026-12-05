// T2.5 read off the AST: an unannotated `let` bound to a literal takes the type of its deliveries
// and stores (a typed parameter, binding, field, element or return it reaches, and every `x = e`
// or `x += e`), joined within the literal's kind; operands do not retype it, and a use of the
// other kind converts at the use (types.md T2.5, D3246, D3343). The pass adds no checking: a
// binding no use constrains keeps the interpreter's default reading.
// Kind: oracle

import type { Expr, FnDecl, Stmt, Ty } from "./syntax.ts";

export type T25Resolver = {
  // The declared type of the parameter argument `i` (or named `name`) of `call` reaches, when the
  // callee is a function the interpreter can name and the type mentions no type parameter.
  paramTy(call: Extract<Expr, { k: "call" }>, i: number, name: string | null): Ty | null;
  // `t`'s numeric kind: a numeric type, or one numeric type beside `null`.
  kindOf(t: Ty): string | null;
  // The numeric kind of a typed expression's static type, null when it has none.
  staticKind(e: Expr): string | null;
  // The literal kind of a name the interpreter holds as a literal `const`, null otherwise.
  constLitKind(name: string): "int" | "float" | null;
  // `t` with its alias resolved (its outermost structure), or `t` itself.
  resolve(t: Ty): Ty;
  // The numeric element kind of the list `e` holds at run time (a hole parameter's argument):
  // the answer depends on the call, so a body that asks is read again at the next one.
  elemKind(e: Expr): string | null;
};

// `lo`: what is stored into the binding (it must hold each); `hi`: what it is delivered to (it must
// fit each). `ties`: bindings a store joins it with, which take one type.
type Cand = { stmt: Extract<Stmt, { k: "let" }>; base: "int" | "float"; lo: Set<string>; hi: Set<string>; ties: Cand[] };
type LitConst = { lit: "int" | "float" };
type ElemOf = { elemOf: Expr };
type Scope = Map<string, Cand | FnDecl | Ty | LitConst | ElemOf | "shadow">;

const INT = ["i32", "i64"], FLOAT = ["f32", "f64"];
const DEFAULT = { int: "i32", float: "f64" } as const;

function treeKind(e: Expr): "int" | "float" | null {
  switch (e.k) {
    case "int": return "int";
    case "float": return "float";
    case "un": return e.op === "-" || e.op === "+" || e.op === "~" ? treeKind(e.e) : null;
    case "bin": {
      if (["==", "!=", "<", "<=", ">", ">=", "&&", "||", "??"].includes(e.op)) return null;
      const l = treeKind(e.l), r = treeKind(e.r);
      if (!l || !r) return null;
      return l === "float" || r === "float" ? "float" : "int";
    }
    default: return null;
  }
}

// The types the pass settles, by `let` statement, for the lets written directly in `body`; only a
// type other than the literal's default is reported.
export function useJoin(body: Stmt[], r: T25Resolver): Map<Stmt, string> {
  const cands: Cand[] = [];
  const own = new Set<Stmt>(body.filter((s) => s.k === "let"));
  const scopes: Scope[] = [new Map()];
  const look = (n: string) => { for (let i = scopes.length - 1; i >= 0; i--) { const x = scopes[i].get(n); if (x !== undefined) return x; } return undefined; };
  const candOf = (e: Expr): Cand | null => { if (e.k !== "id") return null; const x = look(e.name); return x && typeof x === "object" && "stmt" in x ? x : null; };
  const add = (c: Cand, t: Ty | null) => { if (!t) return; const k = r.kindOf(t); if (k) c.hi.add(k); };
  // The candidates a stored value carries through operators and integer or float intrinsics,
  // which a store ties to its target (D3387); a call of any other function hides its operands.
  const INTRINSIC = new Set(["abs", "min", "max", "floor", "ceil", "sqrt", "trunc", "round"]);
  const carried = (x: Expr, out: Cand[]): Cand[] => {
    const c = candOf(x);
    if (c) out.push(c);
    else if (x.k === "bin" && ["+", "-", "*", "/", "%", "&", "|", "^"].includes(x.op)) { carried(x.l, out); carried(x.r, out); }
    else if (x.k === "un" && (x.op === "-" || x.op === "+")) carried(x.e, out);
    else if (x.k === "call" && x.f.k === "id" && INTRINSIC.has(x.f.name) && look(x.f.name) === undefined) for (const a of x.args) carried(a.e, out);
    return out;
  };
  const rets: (Ty | null)[] = [null];

  const paramAt = (e: Extract<Expr, { k: "call" }>, i: number, name: string | null): Ty | null => {
    if (e.f.k === "id") {
      const x = look(e.f.name);
      if (x && typeof x === "object" && "body" in x) {
        const d = x as FnDecl;
        if (d.tparams.length) return null;
        const p = name ? d.params.find((q) => q.name === name) : d.params[i] ?? (d.params.at(-1)?.rest ? d.params.at(-1) : undefined);
        if (!p?.ty) return null;
        return p.rest && p.ty.k === "list" ? p.ty.el : p.ty;
      }
      if (x !== undefined) return null; // a local binding the pass cannot see into
    }
    return r.paramTy(e, i, name);
  };

  // The declared type of a place the pass can name: an annotated binding, an element or map value
  // of one, or a field of a record-typed one.
  const placeTy = (x: Expr): Ty | null => {
    if (x.k === "id") { const t = look(x.name); return t && typeof t === "object" && "k" in t ? t as Ty : null; }
    if (x.k === "index") { const o = placeTy(x.e); const ro = o ? r.resolve(o) : null; return ro?.k === "list" ? ro.el : ro?.k === "map" ? ro.val : null; }
    if (x.k === "member") { const o = placeTy(x.e); const ro = o ? r.resolve(o) : null; return ro?.k === "rec" ? ro.fields.find((f) => f.name === x.name)?.ty ?? null : null; }
    return null;
  };
  // A stored value's numeric kind: an arithmetic tree joins its typed operands' kinds (a literal
  // or a candidate operand adopts the other one), anything else its static type's.
  // A value that reads an untyped parameter or a loop variable is typed per call, not here.
  const untyped = (x: unknown): boolean => {
    if (!x || typeof x !== "object") return false;
    if (Array.isArray(x)) return x.some(untyped);
    const o = x as Record<string, unknown>;
    if (o.k === "id") {
      const b = look(o.name as string);
      if (b === "shadow") return true;
      if (b && typeof b === "object" && "elemOf" in b) return !r.elemKind(b.elemOf);
    }
    if (o.k === "lambda") return false;
    return Object.values(o).some(untyped);
  };
  const valKind = (x: Expr): string | null => {
    if (candOf(x) || treeKind(x)) return null;
    if (x.k === "id") { const b = look(x.name); if (b && typeof b === "object" && "elemOf" in b) return r.elemKind(b.elemOf); }
    if (untyped(x)) return null;
    if (x.k === "bin" && ["+", "-", "*", "/", "%", "&", "|", "^"].includes(x.op)) {
      const l = valKind(x.l), q = valKind(x.r);
      if (!l || !q) return l ?? q;
      for (const o of [INT, FLOAT]) if (o.includes(l) && o.includes(q)) return o.indexOf(l) > o.indexOf(q) ? l : q;
      return null;
    }
    return r.staticKind(x);
  };
  const fnBody = (d: FnDecl) => {
    scopes.push(new Map<string, Cand | FnDecl | Ty | LitConst | "shadow">(d.params.map((p) => [p.name, p.ty && !d.tparams.length ? p.ty : "shadow"])));
    rets.push(d.ret);
    if (Array.isArray(d.body)) block(d.body, false); else expr(d.body, d.ret);
    rets.pop();
    scopes.pop();
  };

  const expr = (e: Expr | null, dest: Ty | null): void => {
    if (!e) return;
    switch (e.k) {
      case "id": { const c = candOf(e); if (c) add(c, dest); return; }
      case "call": {
        expr(e.f, null);
        let pos = 0;
        for (const a of e.args) {
          if (a.e.k === "spread") { expr(a.e.e, null); continue; }
          expr(a.e, paramAt(e, a.name ? -1 : pos, a.name));
          if (!a.name) pos++;
        }
        return;
      }
      case "assign": {
        const c = candOf(e.target);
        if (c && (e.op === "=" || e.op === "+=")) {
          const d = candOf(e.e);
          // A literal binding stored into another takes that one's type, and widens it (D3343).
          const via = carried(e.e, []);
          for (const x of via) if (x !== c) { c.ties.push(x); x.ties.push(c); }
          if (!d) {
            const tk = treeKind(e.e);
            if (tk === "int" && c.base === "int") {
              // A decimal literal outside i32 needs a 64-bit binding; a radix one is a pattern.
              const big = e.e.k === "int" && !e.e.radix && (e.e.v > 2147483647n || e.e.v < -2147483648n);
              if (big) c.lo.add("i64");
            } else if (!tk) {
              const k = valKind(e.e);
              if (k) c.lo.add(k);
            }
          }
          expr(e.e, null);
          return;
        }
        expr(e.target, null);
        expr(e.e, e.op === "=" ? placeTy(e.target) : null);
        return;
      }
      case "lambda": fnBody(e.fn); return;
      case "list": {
        let el: Ty | null = null;
        const rd = dest ? r.resolve(dest) : null;
        if (rd && rd.k === "list") el = rd.el;
        for (const x of e.items) expr(x.k === "spread" ? x.e : x, x.k === "spread" ? null : el);
        return;
      }
      case "obj": {
        const rd = dest ? r.resolve(dest) : null;
        const rec = rd && rd.k === "rec" ? rd : null;
        for (const f of e.fields) expr(f.e, rec?.fields.find((x) => x.name === f.name)?.ty ?? null);
        return;
      }
      case "if": expr(e.c, null); block(e.t, true); if (e.f) block(e.f, true); return;
      case "block": block(e.body, true); return;
      case "match": {
        expr(e.e, null);
        for (const a of e.arms) { if (Array.isArray(a.body)) block(a.body, true); else expr(a.body, null); }
        return;
      }
      case "un": expr(e.e, null); return;
      case "bin": expr(e.l, null); expr(e.r, null); return;
      case "incdec": expr(e.target, null); return;
      case "member": expr(e.e, null); return;
      case "index": expr(e.e, null); expr(e.i, null); return;
      case "as": case "is": expr(e.e, null); return;
      case "spread": expr(e.e, null); return;
      case "interp": for (const p of e.parts) if (typeof p !== "string") expr(p, null); return;
      default: return;
    }
  };

  const block = (ss: Stmt[], nested: boolean) => {
    if (nested) scopes.push(new Map());
    const sc = scopes[scopes.length - 1];
    // Functions are in scope across their block (hoisted); bindings from their declaration on.
    for (const s of ss) if (s.k === "fn") sc.set(s.fn.name, s.fn);
    for (const s of ss) {
      switch (s.k) {
        case "let": {
          if (s.ty) { expr(s.e, s.ty); sc.set(s.name, s.ty); break; }
          if (s.e?.k === "lambda") { expr(s.e, null); sc.set(s.name, s.kind === "const" ? s.e.fn : "shadow"); break; }
          if (s.e?.k === "call" && s.e.f.k === "id" && s.e.f.name === "Map" && s.e.f.targs?.length === 2 && !s.e.args.length) {
            sc.set(s.name, { k: "map", key: s.e.f.targs[0], val: s.e.f.targs[1] });
            break;
          }
          const src = s.e ? candOf(s.e) : null;
          const named = s.e?.k === "id" ? look(s.e.name) : undefined;
          const ck = s.e ? treeKind(s.e) ?? (s.e.k === "id" && !src
            ? (named && typeof named === "object" && "lit" in named ? named.lit : named === undefined ? r.constLitKind(s.e.name) : null)
            : null) : null;
          const base = src ? src.base : ck;
          if (s.kind === "let" && own.has(s) && base) {
            const c: Cand = { stmt: s, base, lo: new Set(), hi: new Set(), ties: [] };
            if (src) { c.ties.push(src); src.ties.push(c); }
            cands.push(c);
            if (!src) expr(s.e, null);
            sc.set(s.name, c);
          } else {
            expr(s.e, null);
            // A literal `const`, or a copy of one, is its literal at every read (T2.4, D3246).
            sc.set(s.name, s.kind === "const" && base && !src ? { lit: base } : "shadow");
          }
          break;
        }
        case "fn": fnBody(s.fn); break;
        case "expr": expr(s.e, null); break;
        case "return": expr(s.e, rets[rets.length - 1]); break;
        case "while": expr(s.c, null); block(s.body, true); break;
        case "forIn": {
          expr(s.e, null);
          scopes.push(new Map<string, Cand | FnDecl | Ty | LitConst | ElemOf | "shadow">([[s.v, s.v2 ? "shadow" : { elemOf: s.e }], ...(s.v2 ? [[s.v2, "shadow" as const] as const] : [])]));
          block(s.body, false);
          scopes.pop();
          break;
        }
        case "forRange": {
          expr(s.a, null); expr(s.b, null); expr(s.step, null);
          scopes.push(new Map([[s.v, "shadow" as const]]));
          block(s.body, false);
          scopes.pop();
          break;
        }
        default: break;
      }
    }
    if (nested) scopes.pop();
  };

  block(body, false);

  // Each class of tied bindings takes one type within its kind: the narrowest every delivery
  // takes, unless a store needs wider (D3343: a store widens the binding it writes).
  const cls = new Map<Cand, Cand[]>();
  for (const c of cands) {
    if (cls.has(c)) continue;
    const group: Cand[] = [], todo = [c];
    while (todo.length) { const x = todo.pop()!; if (cls.has(x) || x.base !== c.base) continue; cls.set(x, group); group.push(x); todo.push(...x.ties); }
  }
  const ty = new Map<Cand, string | null>();
  for (const group of new Set(cls.values())) {
    // An integer literal binding joins a float stored into it (D16293): the class is a float one.
    const floatStore = group[0].base === "int" && group.some((x) => [...x.lo].some((k) => FLOAT.includes(k)));
    const o = group[0].base === "int" && !floatStore ? INT : FLOAT;
    let lo = -1, hi = o.length;
    for (const x of group) {
      for (const k of x.lo) if (o.includes(k)) lo = Math.max(lo, o.indexOf(k));
      for (const k of x.hi) if (o.includes(k)) hi = Math.min(hi, o.indexOf(k));
    }
    const t = hi < o.length && hi >= lo ? o[hi] : lo >= 0 ? o[lo] : null;
    for (const x of group) ty.set(x, t);
  }
  const out = new Map<Stmt, string>();
  for (const c of cands) { const t = ty.get(c); if (t && t !== DEFAULT[c.base]) out.set(c.stmt, t); }
  return out;
}
