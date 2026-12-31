// The oracle's own lexer and parser for the VL subset it interprets. Written from
// docs/spec/lexical.md and docs/spec/expressions.md, not from compiler/parser.vl, so a
// parser defect in the compiler cannot be shared. Anything outside the subset throws
// `Unsupported`, which the runner reports as "not in the oracle subset", never a verdict.
// Kind: lib


export class Unsupported extends Error {}

// `col` is 0-based from the line's start, as the compiler counts it.
export type Tok = { k: string; v: string; nl: boolean; line: number; col?: number; parts?: (string | Tok[])[] };

const PUNCT = [
  ">>>=", "~/=", "<<=", ">>=", "...", "===", "!==", ">>>", "as%", "&&", "||", "??", "?.", "==", "!=", "<=", ">=",
  "<<", ">>", "=>", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "~/", "++", "--",
  "+", "-", "*", "/", "%", "<", ">", "=", "!", "&", "|", "^", "~", "(", ")", "[", "]", "{",
  "}", ",", ":", ";", ".", "?", "@",
];

export function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0, line = 1, nl = true, lineAt = 0, at = 0;
  const push = (k: string, v: string, extra?: Partial<Tok>) => {
    out.push({ k, v, nl, line, col: at - lineAt, ...extra });
    nl = false;
  };
  while (i < src.length) {
    const c = src[i];
    at = i;
    if (c === "\n") { nl = true; line++; i++; lineAt = i; continue; }
    if (c === " " || c === "\t" || c === "\r") { i++; continue; }
    if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") throw new Unsupported("block comment");
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) j++;
      if (src.slice(i, j) === "as" && src[j] === "%") { push("p", "as%"); i = j + 1; continue; }
      push("id", src.slice(i, j));
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      if (c === "0" && /[xXbBoO]/.test(src[i + 1] ?? "")) {
        j += 2;
        while (j < src.length && /[0-9A-Fa-f_]/.test(src[j])) j++;
        push("int", src.slice(i, j).replace(/_/g, ""), { parts: ["radix"] });
      } else {
        while (j < src.length && /[0-9_]/.test(src[j])) j++;
        let isFloat = false;
        if (src[j] === "." && /[0-9]/.test(src[j + 1] ?? "")) {
          isFloat = true;
          j++;
          while (j < src.length && /[0-9_]/.test(src[j])) j++;
        }
        if (/[eE]/.test(src[j] ?? "") && /[-+0-9]/.test(src[j + 1] ?? "")) {
          isFloat = true;
          j += 2;
          while (j < src.length && /[0-9_]/.test(src[j])) j++;
        }
        push(isFloat ? "float" : "int", src.slice(i, j).replace(/_/g, ""));
      }
      i = j;
      continue;
    }
    if (c === '"') {
      const parts: (string | Tok[])[] = [];
      let buf = "";
      i++;
      while (i < src.length && src[i] !== '"') {
        // L7.1: a raw line break is part of the string; the lexer still counts the line.
        if (src[i] === "\n") { buf += "\n"; i++; line++; lineAt = i; continue; }
        if (src[i] === "\\") {
          const e = src[i + 1];
          // L7.1: `\` before a line break removes the break and the next line's leading whitespace.
          if (e === "\n" || (e === "\r" && src[i + 2] === "\n")) {
            i += e === "\n" ? 2 : 3;
            line++;
            lineAt = i;
            while (src[i] === " " || src[i] === "\t") i++;
            continue;
          }
          // L7.2: `\xHH` is the one code point U+00HH, as the compiler's lexer counts it.
          if (e === "x" && /^[0-9a-fA-F]{2}$/.test(src.slice(i + 2, i + 4))) {
            buf += String.fromCharCode(parseInt(src.slice(i + 2, i + 4), 16));
            i += 4;
            continue;
          }
          if (e === "{") {
            let depth = 1, j = i + 2;
            while (j < src.length && depth > 0) {
              if (src[j] === "{") depth++;
              else if (src[j] === "}") depth--;
              j++;
            }
            parts.push(buf);
            buf = "";
            parts.push(lex(src.slice(i + 2, j - 1)));
            i = j;
            continue;
          }
          const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", '"': '"', "'": "'", "0": "\0", b: "\b", f: "\f", v: "\v" };
          if (e in simple) { buf += simple[e]; i += 2; continue; }
          if (e === "u" && /^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) {
            buf += String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16));
            i += 6;
            continue;
          }
          if (e === "u" && src[i + 2] === "{") {
            const j = src.indexOf("}", i);
            buf += String.fromCodePoint(parseInt(src.slice(i + 3, j), 16));
            i = j + 1;
            continue;
          }
          throw new Unsupported("string escape \\" + e);
        }
        buf += src[i++];
      }
      i++;
      parts.push(buf);
      push("str", parts.length === 1 ? buf : "", parts.length === 1 ? {} : { parts });
      continue;
    }
    // L6.1: a char literal is its one character's code point, an integer; strings' escapes apply.
    if (c === "'") {
      const j = src.indexOf("'", src[i + 1] === "\\" ? i + 3 : i + 2);
      const body = j < 0 ? "" : src.slice(i + 1, j);
      const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"', "0": "\0", b: "\b", f: "\f", v: "\v" };
      let ch: string;
      if (body.startsWith("\\u{")) ch = String.fromCodePoint(parseInt(body.slice(3, -1), 16));
      else if (/^\\u[0-9a-fA-F]{4}$/.test(body)) ch = String.fromCharCode(parseInt(body.slice(2), 16));
      else if (/^\\x[0-9a-fA-F]{2}$/.test(body)) ch = String.fromCharCode(parseInt(body.slice(2), 16));
      else if (body.length === 2 && body[0] === "\\" && body[1] in simple) ch = simple[body[1]];
      else ch = body;
      if (j < 0 || [...ch].length !== 1 || body.includes("\n")) throw new Unsupported("char literal");
      push("int", String(ch.codePointAt(0)!));
      i = j + 1;
      continue;
    }
    if (c === "`") throw new Unsupported("quote " + c);
    const p = PUNCT.find((p) => src.startsWith(p, i));
    if (!p) throw new Unsupported("character " + JSON.stringify(c));
    push("p", p);
    i += p.length;
  }
  out.push({ k: "eof", v: "", nl: true, line });
  return out;
}

// ── AST ────────────────────────────────────────────────────────────────────────────

export type Ty =
  | { k: "name"; name: string; args: Ty[] }
  | { k: "list"; el: Ty; ro?: boolean }
  | { k: "map"; key: Ty; val: Ty; ident?: boolean }
  | { k: "union"; arms: Ty[] }
  | { k: "rec"; fields: { name: string; ty: Ty; opt: boolean }[] }
  | { k: "fn"; params: Ty[]; ret: Ty }
  | { k: "lit"; v: string | bigint | boolean }
  | { k: "null" }
  // T3.5: `A & B` (the interpreter reduces it) and `!T`, written only inside one.
  | { k: "inter"; arms: Ty[] }
  | { k: "not"; t: Ty }
  // T11: `typeof x.f`, a binding's type, resolved where the annotation is read.
  | { k: "typeof"; path: string[] };

export type Param = { name: string; ty: Ty | null; def: Expr | null; opt: boolean; rest: boolean };
// `col`: a lambda's first token's column.
// `held` is set on a lambda that an un-annotated `let` or `const` begins with.
export type FnDecl = { name: string; tparams: string[]; params: Param[]; ret: Ty | null; body: Stmt[] | Expr; line: number; col?: number; held?: boolean };

export type Expr =
  | { k: "int"; v: bigint; radix: boolean }
  | { k: "float"; v: number; raw: string }
  | { k: "str"; v: string }
  | { k: "interp"; parts: (string | Expr)[] }
  | { k: "bool"; v: boolean }
  | { k: "null" }
  | { k: "id"; name: string; line: number; col?: number; targs?: Ty[] }
  | { k: "list"; items: Expr[]; line?: number; col?: number } // items may hold spread
  | { k: "spread"; e: Expr }
  | { k: "val"; v: unknown } // an already-evaluated operand (the interpreter's own, never parsed)
  | { k: "obj"; fields: { name: string; e: Expr }[]; line?: number; col?: number }
  | { k: "un"; op: string; e: Expr }
  | { k: "bin"; op: string; l: Expr; r: Expr }
  | { k: "assign"; op: string; target: Expr; e: Expr; line: number }
  | { k: "incdec"; op: string; prefix: boolean; target: Expr }
  | { k: "call"; f: Expr; args: { name: string | null; e: Expr }[]; line: number }
  | { k: "member"; e: Expr; name: string; opt: boolean; line?: number; col?: number }
  | { k: "index"; e: Expr; i: Expr }
  | { k: "as"; e: Expr; mode: string; ty: Ty; line: number }
  | { k: "is"; e: Expr; ty: Ty; neg: boolean }
  | { k: "lambda"; fn: FnDecl }
  | { k: "if"; c: Expr; t: Stmt[]; f: Stmt[] | null }
  | { k: "block"; body: Stmt[] }
  | { k: "lblock"; label: string; body: Stmt[] }
  | { k: "loop"; s: Stmt }
  | { k: "match"; e: Expr; arms: { pats: (Expr | Ty | "_")[]; body: Expr | Stmt[]; binds?: string[] }[] };

export type Stmt =
  | { k: "let"; kind: "let" | "const"; name: string; ty: Ty | null; e: Expr | null; line?: number }
  | { k: "fn"; fn: FnDecl }
  | { k: "type"; name: string; params: string[]; ty: Ty; nominal?: boolean }
  | { k: "expr"; e: Expr }
  | { k: "return"; e: Expr | null }
  | { k: "break"; label: string | null; e?: Expr | null }
  | { k: "continue"; label: string | null }
  | { k: "while"; c: Expr; body: Stmt[]; label: string | null }
  | { k: "forIn"; v: string; v2: string | null; e: Expr; body: Stmt[]; label: string | null }
  | { k: "forRange"; v: string; a: Expr; b: Expr; incl: boolean; step: Expr | null; body: Stmt[]; label: string | null }
  | { k: "import"; names: { name: string; as: string }[]; from: string };

// ── parser ─────────────────────────────────────────────────────────────────────────

const BIN: string[][] = [
  ["??", "||"], ["&&"], ["==", "!=", "===", "!=="], ["<", "<=", ">", ">="], ["|"], ["^"], ["&"], ["<<", ">>", ">>>"],
  ["+", "-"], ["*", "/", "~/", "%"],
];

export class Parser {
  i = 0;
  noBrace = 0; // >0 while parsing an `if`/`while`/`for` head: `{` opens the body
  t: Tok[];
  constructor(t: Tok[]) { this.t = t; }
  peek(o = 0): Tok { return this.t[Math.min(this.i + o, this.t.length - 1)]; }
  at(v: string, o = 0): boolean { const t = this.peek(o); return (t.k === "p" || t.k === "id") && t.v === v; }
  eat(v: string): boolean { if (this.at(v)) { this.i++; return true; } return false; }
  want(v: string): Tok {
    if (!this.at(v)) throw new Unsupported(`parse: want ${v}, got ${this.peek().v || this.peek().k} at line ${this.peek().line}`);
    return this.t[this.i++];
  }
  ident(): string {
    const t = this.peek();
    if (t.k !== "id") throw new Unsupported(`parse: want identifier, got ${t.v || t.k} at line ${t.line}`);
    this.i++;
    return t.v;
  }

  program(): Stmt[] {
    const out: Stmt[] = [];
    while (this.peek().k !== "eof") { if (!this.eat(";")) out.push(this.stmt()); }
    return out;
  }

  block(): Stmt[] {
    this.want("{");
    const saved = this.noBrace;
    this.noBrace = 0;
    const out: Stmt[] = [];
    while (!this.at("}")) { if (!this.eat(";")) out.push(this.stmt()); }
    this.want("}");
    this.noBrace = saved;
    return out;
  }

  stmt(): Stmt {
    let label: string | null = null;
    if (this.at("@") && this.peek(1).k === "id") {
      this.i++;
      label = this.ident();
    }
    if (this.at("export")) {
      this.i++;
      // `export { a } from "./m"` re-exports: within the module it binds as an import does.
      if (this.at("{")) { this.i--; this.t[this.i] = { ...this.t[this.i], v: "import" }; return this.importStmt(); }
    }
    const t = this.peek();
    if (t.k === "id") {
      switch (t.v) {
        case "import": return this.importStmt();
        case "const": case "let": {
          this.i++;
          const name = this.ident();
          const ty = this.eat(":") ? this.ty() : null;
          const e = this.eat("=") ? this.expr() : null;
          if (!ty && e?.k === "lambda") e.fn.held = true;
          return { k: "let", kind: t.v as "let" | "const", name, ty, e, line: t.line };
        }
        case "extern": throw new Unsupported("extern declaration");
        // E11.5: `get x(self: T): R { … }` declares a getter, read as `v.x`.
        case "get": {
          if (this.peek(1).k !== "id" || !this.at("(", 2)) break;
          this.i++;
          return { k: "fn", fn: this.fnDecl("get " + this.ident()) };
        }
        case "function": {
          this.i++;
          // an operator function is named by its operator in quotes: function "+"(self: V, o: V)
          const nt = this.peek();
          if (nt.k === "str") { this.i++; return { k: "fn", fn: this.fnDecl(nt.v) }; }
          // or by the bare operator: function +(self: V, o: V)
          if (nt.k === "p" && ["+", "-", "*", "/", "~/", "%", "<", ">", "<=", ">=", "==", "!="].includes(nt.v)) { this.i++; return { k: "fn", fn: this.fnDecl(nt.v) }; }
          return { k: "fn", fn: this.fnDecl(this.ident()) };
        }
        case "type": {
          if (this.peek(1).k !== "id") break;
          this.i++;
          const name = this.ident();
          const params = this.tparams();
          this.want("=");
          // T10.2: a nominal type is erased, so at run time it is its representation; only a
          // union's width arm reads that it was declared `new`.
          const nominal = this.eat("new");
          return { k: "type", name, params, ty: this.ty(), nominal };
        }
        case "flat": case "class": case "interface": case "enum": case "async": case "try": case "throw":
          throw new Unsupported(t.v);
        case "return": {
          this.i++;
          const n = this.peek();
          if (n.nl || n.k === "eof" || this.at("}") || this.at(";")) return { k: "return", e: null };
          return { k: "return", e: this.expr() };
        }
        case "break": case "continue": {
          this.i++;
          let lab: string | null = null;
          if (this.at("@") && !this.peek().nl) { this.i++; lab = this.ident(); }
          // S6.4: `break v` leaves a loop (or `break @B v` a labelled block) with the value `v`.
          if (t.v === "break" && !this.peek().nl && !this.at("}") && !this.at(";") && this.peek().k !== "eof") return { k: "break", label: lab, e: this.expr() };
          if (!this.peek().nl && !this.at("}") && !this.at(";") && this.peek().k !== "eof") throw new Unsupported("continue with value");
          return { k: t.v as "break", label: lab };
        }
        case "while": {
          this.i++;
          this.noBrace++;
          const c = this.expr();
          this.noBrace--;
          return { k: "while", c, body: this.block(), label };
        }
        case "for": {
          this.i++;
          const v = this.ident();
          const v2 = this.eat(",") ? this.ident() : null;
          this.want("in");
          this.noBrace++;
          const a = this.expr();
          if (this.at("to") || this.at("until")) {
            const incl = this.peek().v === "to";
            this.i++;
            const b = this.expr();
            const step = this.eat("step") ? this.expr() : null;
            this.noBrace--;
            return { k: "forRange", v, a, b, incl, step, body: this.block(), label };
          }
          this.noBrace--;
          return { k: "forIn", v, v2, e: a, body: this.block(), label };
        }
      }
    }
    // S6.3, E13.4: `@B { … }` is a labelled block.
    if (label && this.at("{")) return { k: "expr", e: { k: "lblock", label, body: this.block() } };
    if (this.at("{") && !this.objAhead()) return { k: "expr", e: { k: "block", body: this.block() } };
    return { k: "expr", e: this.expr() };
  }

  // S3.5: braces whose first token is a name followed by `:` or `,` hold an object.
  // An `if` arm: a block, or a record literal written as the arm (`if c { a: 3 } else { a: 4 }`).
  armBlock(): Stmt[] {
    if (!this.at("{") || !this.objAhead()) return this.block();
    const saved = this.noBrace;
    this.noBrace = 0;
    const e = this.primary();
    this.noBrace = saved;
    return [{ k: "expr", e }];
  }
  objAhead(): boolean {
    const a = this.peek(1), b = this.peek(2);
    if (a.k === "p" && a.v === "}") return false;
    return (a.k === "id" || a.k === "str") && b.k === "p" && (b.v === ":" || b.v === ",");
  }
  // Whether the `{` at the cursor opens a field list, the compiler's `looksLikeFieldList` (owner
  // ruling A1): a lambda's braces are then an object literal, `(x) => { x }` the object `{ x: x }`.
  // Each entry is a name, `name: expr` or `...expr`, comma-separated; empty braces are a block.
  fieldListAhead(): boolean {
    const isP = (j: number, v: string) => this.t[j]?.k === "p" && this.t[j].v === v;
    let j = this.i + 1;
    if (isP(j, "}")) return false;
    for (;;) {
      const t = this.t[j];
      if (isP(j, "...")) j = this.fieldEnd(j + 1);
      else if (t && ((t.k === "id" && !STMT_KEYWORDS.has(t.v)) || t.k === "str")) {
        j++;
        if (isP(j, ":")) j = this.fieldEnd(j + 1);
        else if (t.k === "str") return false;
      } else return false;
      if (j < 0) return false;
      if (!isP(j, ",")) return isP(j, "}");
      j++;
      if (isP(j, "}")) return true;
    }
  }
  // The index of the `,` or `}` ending a field's expression from `j`, at bracket depth 0, or -1.
  fieldEnd(j: number): number {
    let d = 0;
    for (; j < this.t.length && this.t[j].k !== "eof"; j++) {
      const t = this.t[j];
      if (t.k !== "p") continue;
      if (d === 0 && (t.v === "," || t.v === "}")) return j;
      if (t.v === "(" || t.v === "[" || t.v === "{") d++;
      else if (t.v === ")" || t.v === "]" || t.v === "}") d--;
    }
    return -1;
  }

  importStmt(): Stmt {
    this.want("import");
    this.want("{");
    const names: { name: string; as: string }[] = [];
    while (!this.eat("}")) {
      const name = this.ident();
      const as = this.eat("as") ? this.ident() : name;
      names.push({ name, as });
      this.eat(",");
    }
    this.want("from");
    const t = this.peek();
    if (t.k !== "str") throw new Unsupported("import source");
    this.i++;
    return { k: "import", names, from: t.v };
  }

  tparams(): string[] {
    const ps: string[] = [];
    if (this.eat("<")) {
      while (!this.eat(">")) {
        ps.push(this.ident());
        if (this.eat(":")) this.ty();
        this.eat(",");
      }
    }
    return ps;
  }

  fnDecl(name: string): FnDecl {
    const line = this.peek().line;
    const tparams = this.tparams();
    const params = this.params();
    const ret = this.eat(":") ? this.ty() : null;
    if (this.eat("=>")) return { name, tparams, params, ret, body: this.expr(), line };
    // A declaration's body may be a bare expression: `function add(a: i32, b: i32) a + b`.
    if (!this.at("{")) return { name, tparams, params, ret, body: this.expr(), line };
    return { name, tparams, params, ret, body: this.block(), line };
  }

  params(): Param[] {
    this.want("(");
    const ps: Param[] = [];
    while (!this.eat(")")) {
      const rest = this.eat("...");
      const name = this.ident();
      const opt = this.eat("?");
      const declared = this.eat(":") ? this.ty() : null;
      // An optional parameter `b?: T` has type `T | null` (functions.md §T8.2).
      const ty: Ty | null = opt && declared ? { k: "union", arms: [declared, { k: "null" }] } : declared;
      const def = this.eat("=") ? this.expr() : null;
      ps.push({ name, ty, def, opt, rest });
      this.eat(",");
    }
    return ps;
  }

  // A function type's parameters: each `name: T`, `name?: T`, `...name: T` or a bare type `T`.
  fnTyParams(): Ty[] {
    this.want("(");
    const ps: Ty[] = [];
    while (!this.eat(")")) {
      this.eat("...");
      const named = this.peek().k === "id" && (this.at(":", 1) || (this.at("?", 1) && this.at(":", 2)));
      if (named) { this.ident(); this.eat("?"); this.want(":"); }
      ps.push(this.ty());
      this.eat(",");
    }
    return ps;
  }

  // ── types ──
  ty(): Ty {
    this.eat("|");
    const arms = [this.tyPostfix()];
    while (this.eat("|")) arms.push(this.tyPostfix());
    const first: Ty = arms.length === 1 ? arms[0] : { k: "union", arms };
    if (!this.at("&")) return first;
    const parts: Ty[] = [first];
    while (this.eat("&")) parts.push(this.eat("!") ? { k: "not", t: this.tyPostfix() } : this.tyPostfix());
    return { k: "inter", arms: parts };
  }
  tyPostfix(): Ty {
    let t = this.tyAtom();
    while (this.at("[") && this.at("]", 1) && !this.peek().nl) { this.i += 2; t = { k: "list", el: t }; }
    return t;
  }
  tyAtom(): Ty {
    const t = this.peek();
    if (t.k === "str") { this.i++; return { k: "lit", v: t.v }; }
    if (t.k === "int") { this.i++; return { k: "lit", v: BigInt(t.v) }; }
    if (t.k === "float") { this.i++; return { k: "lit", v: "\u0000float:" + t.v }; }
    if (t.k === "p" && t.v === "-" && this.peek(1).k === "int") { this.i += 2; return { k: "lit", v: -BigInt(this.peek(-1).v) }; }
    if (this.eat("(")) {
      // a parenthesised type or a function type
      const save = this.i;
      let depth = 1, j = this.i;
      while (depth > 0) {
        const v = this.t[j].v;
        if (this.t[j].k === "p" && (v === "(")) depth++;
        if (this.t[j].k === "p" && (v === ")")) depth--;
        j++;
      }
      if (this.t[j]?.v === "=>") {
        this.i = save - 1;
        const ps = this.fnTyParams();
        this.want("=>");
        return { k: "fn", params: ps, ret: this.ty() };
      }
      const inner = this.ty();
      this.want(")");
      return inner;
    }
    if (this.eat("{")) {
      if (this.eat("[")) {
        if (this.peek().k === "id" && this.at(":", 1)) this.i += 2;
        const key = this.ty();
        this.want("]");
        this.want(":");
        const val = this.ty();
        this.eat(",");
        this.want("}");
        return { k: "map", key, val };
      }
      const fields: { name: string; ty: Ty; opt: boolean }[] = [];
      while (!this.eat("}")) {
        // `readonly` is contextual: a modifier when a field name follows it, else the field's name.
        if (this.at("readonly") && this.peek(1).k === "id") this.i++;
        const name = this.ident();
        const opt = this.eat("?");
        // A method member `f(a: A): R` is a field of function type (a bound's witness, T9.2).
        if (this.eat("(")) {
          const params: Ty[] = [];
          while (!this.eat(")")) {
            if (this.peek().k === "id" && this.at(":", 1)) this.i += 2;
            params.push(this.ty());
            this.eat(",");
          }
          this.want(":");
          fields.push({ name, ty: { k: "fn", params, ret: this.ty() }, opt });
          if (!this.eat(",")) this.eat(";");
          continue;
        }
        this.want(":");
        fields.push({ name, ty: this.ty(), opt });
        if (!this.eat(",")) this.eat(";");
      }
      return { k: "rec", fields };
    }
    // T11: `typeof` is contextual, a type operator only before a name.
    if (this.at("typeof") && this.peek(1).k === "id") {
      this.i++;
      const path = [this.ident()];
      while (this.at(".") && this.peek(1).k === "id") { this.i++; path.push(this.ident()); }
      // `typeof f<A>` (T11.3): the instance's type arguments, erased here
      if (this.at("<")) {
        this.i++;
        for (;;) {
          if (this.at(">>")) { this.t[this.i] = { ...this.peek(), v: ">" }; this.t.splice(this.i, 0, { ...this.peek() }); }
          if (this.eat(">")) break;
          this.ty();
          this.eat(",");
        }
      }
      return { k: "typeof", path };
    }
    const name = this.ident();
    if (name === "null") return { k: "null" };
    if (name === "true" || name === "false") return { k: "lit", v: name === "true" };
    // A `readonly` type is its type, marked: a store of a typed list into a readonly list place
    // converts a copy, and of a fresh literal makes a live view.
    // `readonly` is contextual: with no type after it, it is a type's name (`type readonly = ..`).
    const tyAfter = this.peek().k === "id" || this.at("(") || this.at("{") || this.at("[");
    if (name === "readonly" && tyAfter) { const t = this.tyPostfix(); return t.k === "list" ? { ...t, ro: true } : t; }
    const args: Ty[] = [];
    // A builtin scalar takes no type arguments: `x as f64 < y` is a comparison.
    // Type arguments open with a type: `d as Meters < 2.5` is a comparison.
    const a1 = this.peek(1);
    const argStart = a1.k === "id" || a1.k === "str" || ["(", "{", "["].includes(a1.v) ||
      (a1.k === "int" && [">", "|", ","].includes(this.peek(2).v));
    if (this.at("<") && !this.peek().nl && !BUILTIN_SCALARS.has(name) && argStart) {
      this.i++;
      for (;;) {
        // `>>` closes this list and the one around it: split it before testing for the close
        if (this.at(">>")) { this.t[this.i] = { ...this.peek(), v: ">" }; this.t.splice(this.i, 0, { ...this.peek() }); }
        if (this.at(">>>")) { this.t[this.i] = { ...this.peek(), v: ">" }; this.t.splice(this.i, 0, { ...this.peek() }, { ...this.peek() }); }
        if (this.eat(">")) break;
        args.push(this.ty());
        this.eat(",");
      }
    }
    // A program's own `type Map` hides the built-in one.
    const isMap = name === "Map" || name === "IdentityMap";
    const own = isMap && this.t.some((t, i) => t.v === name && this.t[i - 1]?.v === "type");
    if (isMap && args.length === 2 && !own) return { k: "map", key: args[0], val: args[1], ...(name === "Map" ? {} : { ident: true }) };
    return { k: "name", name, args };
  }

  // ── expressions ──
  expr(): Expr {
    const l = this.binary(0);
    for (const op of ["=", "+=", "-=", "*=", "/=", "~/=", "%=", "&=", "|=", "^=", "<<=", ">>=", ">>>="]) {
      if (this.at(op) && this.peek().k === "p") {
        const line = this.t[this.i++].line;
        return { k: "assign", op, target: l, e: this.expr(), line };
      }
    }
    return l;
  }

  binary(level: number): Expr {
    if (level === BIN.length) return this.castChain();
    let l = this.binary(level + 1);
    for (;;) {
      const t = this.peek();
      if (t.k !== "p" || !BIN[level].includes(t.v)) return l;
      // A line-leading `-` with no space after it starts a statement; `- b` continues.
      const nx = this.peek(1);
      if (t.v === "-" && t.nl && nx && !nx.nl && nx.line === t.line && nx.col === (t.col ?? -2) + 1) return l;
      this.i++;
      l = { k: "bin", op: t.v, l, r: this.binary(level + 1) };
    }
  }

  castChain(): Expr {
    let e = this.unary();
    for (;;) {
      if (this.at("as") && !this.peek().nl) {
        const line = this.peek().line;
        this.i++;
        let mode = "as";
        if (this.at("?") || this.at("!")) { mode = "as" + this.peek().v; this.i++; }
        e = { k: "as", e, mode, ty: this.tyPostfix(), line };
        continue;
      }
      if (this.at("as%")) {
        const line = this.peek().line;
        this.i++;
        e = { k: "as", e, mode: "as%", ty: this.tyPostfix(), line };
        continue;
      }
      if ((this.at("is") || (this.at("!") && this.at("is", 1))) && !this.peek().nl) {
        const neg = this.at("!");
        this.i += neg ? 2 : 1;
        e = { k: "is", e, ty: this.ty(), neg };
        continue;
      }
      if (this.at("!is")) throw new Unsupported("!is");
      return e;
    }
  }

  unary(): Expr {
    const t = this.peek();
    if (t.k === "p" && ["-", "!", "~", "+"].includes(t.v)) {
      this.i++;
      if (t.v !== "!") return { k: "un", op: t.v, e: this.unary() };
      // E1.4: `!x is T` is `!(x is T)`; otherwise `!` binds tighter than `as`.
      const at = this.i, test = this.castChain();
      if (test.k === "is") return { k: "un", op: t.v, e: test };
      this.i = at;
      return { k: "un", op: t.v, e: this.unary() };
    }
    if (t.k === "p" && (t.v === "++" || t.v === "--")) {
      this.i++;
      return { k: "incdec", op: t.v, prefix: true, target: this.unary() };
    }
    return this.postfix(this.primary());
  }

  postfix(e: Expr): Expr {
    for (;;) {
      const t = this.peek();
      if (t.k !== "p") return e;
      if (t.v === "." || t.v === "?.") {
        this.i++;
        const nt = this.peek();
        if (nt.k === "int") throw new Unsupported("numeric member");
        const mt = this.peek();
        e = { k: "member", e, name: this.ident(), opt: t.v === "?.", line: mt.line, col: (mt.col ?? 0) + 1 };
        continue;
      }
      if (t.nl) return e;
      if (t.v === "(") {
        this.i++;
        const args: { name: string | null; e: Expr }[] = [];
        // Inside a call's parentheses a `{` is a record again, even in an `if`/`for` head.
        const saved = this.noBrace;
        this.noBrace = 0;
        while (!this.eat(")")) {
          let name: string | null = null;
          if (this.peek().k === "id" && this.at(":", 1)) { name = this.ident(); this.i++; }
          if (this.eat("...")) args.push({ name, e: { k: "spread", e: this.expr() } });
          else args.push({ name, e: this.expr() });
          this.eat(",");
        }
        this.noBrace = saved;
        e = { k: "call", f: e, args, line: t.line };
        continue;
      }
      if (t.v === "[") {
        this.i++;
        const i = this.expr();
        this.want("]");
        e = { k: "index", e, i };
        continue;
      }
      if (t.v === "++" || t.v === "--") {
        this.i++;
        e = { k: "incdec", op: t.v, prefix: false, target: e };
        continue;
      }
      // E8.8: a postfix `!` is the non-null assertion; before `is` it is the negated test.
      if (t.v === "!" && !this.at("is", 1)) {
        this.i++;
        e = { k: "un", op: "p!", e };
        continue;
      }
      if (t.v === "<" && this.looksLikeTypeArgs(e.k !== "call")) {
        // explicit type arguments before `(`, or ending an expression that is no call's result
        // (T9.1): kept on a name, erased elsewhere
        this.i++;
        const targs: Ty[] = [];
        for (;;) {
          if (this.at(">>")) { this.t[this.i] = { ...this.peek(), v: ">" }; this.t.splice(this.i, 0, { ...this.peek() }); }
        if (this.at(">>>")) { this.t[this.i] = { ...this.peek(), v: ">" }; this.t.splice(this.i, 0, { ...this.peek() }, { ...this.peek() }); }
          if (this.eat(">")) break;
          targs.push(this.ty());
          this.eat(",");
        }
        if (e.k === "id") e = { ...e, targs };
        continue;
      }
      return e;
    }
  }

  looksLikeTypeArgs(instOk = false): boolean {
    let j = this.i + 1, depth = 1, parens = 0;
    while (j < this.t.length && depth > 0) {
      const t = this.t[j];
      // A `)` closing a paren opened before the `<` ends the scan: `two((a < b), c > (a))`.
      if (t.k === "p" && t.v === "(") parens++;
      else if (t.k === "p" && t.v === ")" && --parens < 0) return false;
      if (t.k === "p" && t.v === "<") depth++;
      else if (t.k === "p" && t.v === ">") depth--;
      // nested arguments close together: `f<Set<i32>>(x)`
      else if (t.k === "p" && (t.v === ">>" || t.v === ">>>")) { depth -= t.v.length; if (depth < 0) return false; }
      // a function type (`(a: i32) => i32`) is a type argument too
      else if (t.k === "p" && !["[", "]", "|", ",", "{", "}", ":", "(", ")", "=>"].includes(t.v)) return false;
      // A statement keyword is past the end of any type: `off < 0 { .. } if n > (..)` is a compare.
      else if (t.k === "id" && STMT_KEYWORDS.has(t.v)) return false;
      j++;
    }
    const n = this.t[j];
    if (n?.v === "(") return true;
    // an instantiation expression: nothing after the `>` continues the expression
    return instOk && depth === 0 && (!n || n.k === "eof" || !!n.nl || [")", "]", "}", ",", ";"].includes(n.v));
  }

  isLambdaAhead(): boolean {
    // at `(`: find the matching `)`, then `=>` or `: T =>`
    let j = this.i, depth = 0;
    for (; j < this.t.length; j++) {
      const t = this.t[j];
      if (t.k === "p" && (t.v === "(" || t.v === "[" || t.v === "{")) depth++;
      if (t.k === "p" && (t.v === ")" || t.v === "]" || t.v === "}")) { depth--; if (depth === 0) break; }
    }
    const n = this.t[j + 1];
    if (!n) return false;
    if (n.v === "=>") return true;
    if (n.v !== ":") return false;
    for (let k = j + 2; k < this.t.length && k < j + 40; k++) {
      if (this.t[k].v === "=>") return true;
      if (this.t[k].nl) return false;
    }
    return false;
  }

  primary(): Expr {
    const t = this.peek();
    if (t.k === "int") { this.i++; return { k: "int", v: BigInt(t.v), radix: !!t.parts }; }
    if (t.k === "float") { this.i++; return { k: "float", v: Number(t.v), raw: t.v }; }
    if (t.k === "str") {
      this.i++;
      if (!t.parts) return { k: "str", v: t.v };
      return {
        k: "interp",
        parts: t.parts.map((p) => typeof p === "string" ? p : new Parser([...p, { k: "eof", v: "", nl: true, line: t.line }]).expr()),
      };
    }
    if (t.k === "p") {
      if (t.v === "(") {
        if (this.isLambdaAhead()) {
          const line = t.line;
          const params = this.params();
          const ret = this.eat(":") ? this.ty() : null;
          this.want("=>");
          const saved = this.noBrace;
          this.noBrace = 0;
          const body = this.at("{") && !this.fieldListAhead() ? this.block() : this.expr();
          this.noBrace = saved;
          return { k: "lambda", fn: { name: "<lambda>", tparams: [], params, ret, body, line, col: t.col } };
        }
        this.i++;
        const saved = this.noBrace;
        this.noBrace = 0;
        const e = this.expr();
        this.noBrace = saved;
        this.want(")");
        return e;
      }
      if (t.v === "[") {
        this.i++;
        const items: Expr[] = [];
        // Inside brackets a `{` is a record again, even in an `if`/`for` head.
        const saved = this.noBrace;
        this.noBrace = 0;
        while (!this.eat("]")) {
          if (this.eat("...")) items.push({ k: "spread", e: this.expr() });
          else items.push(this.expr());
          this.eat(",");
        }
        this.noBrace = saved;
        return { k: "list", items, line: t.line, col: t.col };
      }
      if (t.v === "{" && this.noBrace === 0) {
        this.i++;
        const fields: { name: string; e: Expr }[] = [];
        while (!this.eat("}")) {
          const nt = this.peek();
          const name = nt.k === "str" ? (this.i++, nt.v) : this.ident();
          if (this.eat(":")) fields.push({ name, e: this.expr() });
          else fields.push({ name, e: { k: "id", name, line: nt.line } });
          this.eat(",");
        }
        return { k: "obj", fields, line: t.line, col: t.col };
      }
      // E13.4, S6.4: a labelled block or a loop in value position.
      if (t.v === "@") {
        const s = this.stmt();
        if (s.k === "expr" && s.e.k === "lblock") return s.e;
        if (s.k === "while" || s.k === "forIn" || s.k === "forRange") return { k: "loop", s };
        throw new Unsupported("label here");
      }
    }
    // S2.3: `finish r` is the intrinsic call `$finish(r)`, a name no program can spell.
    if (t.k === "id" && t.v === "finish" && this.peek(1).k === "id") {
      this.i++;
      const r = this.peek();
      this.i++;
      return { k: "call", f: { k: "id", name: "$finish", line: t.line }, args: [{ name: null, e: { k: "id", name: r.v, line: r.line } }], line: t.line };
    }
    if (t.k === "id") {
      switch (t.v) {
        case "true": case "false": this.i++; return { k: "bool", v: t.v === "true" };
        case "null": this.i++; return { k: "null" };
        // S6.4: a loop in value position is an expression, its value the `break v` that left it.
        case "for": case "while": {
          const s = this.stmt();
          return { k: "loop", s };
        }
        case "if": {
          this.i++;
          this.noBrace++;
          const c = this.expr();
          this.noBrace--;
          const tb = this.armBlock();
          let fb: Stmt[] | null = null;
          if (this.at("else")) {
            this.i++;
            if (this.at("if")) fb = [{ k: "expr", e: this.primary() }];
            else fb = this.armBlock();
          }
          return { k: "if", c, t: tb, f: fb };
        }
        case "match": {
          this.i++;
          this.noBrace++;
          const e = this.expr();
          this.noBrace--;
          this.want("{");
          const arms: { pats: (Expr | Ty | "_")[]; body: Expr | Stmt[]; binds?: string[] }[] = [];
          while (!this.eat("}")) {
            const pats: (Expr | Ty | "_")[] = [];
            let binds: string[] | undefined;
            do {
              if (this.eat("_")) pats.push("_");
              else if ((this.peek().k === "id" && !["null", "true", "false"].includes(this.peek().v)) || this.at("{")) {
                const named = this.peek().k === "id";
                pats.push(this.tyPostfix());
                // A binding arm `A{a, b} =>` binds the matched record's fields by name.
                if (named && this.at("{") && !this.peek().nl) {
                  this.i++;
                  binds = [];
                  while (!this.eat("}")) {
                    const f = this.peek().v;
                    this.i++;
                    binds.push(this.eat(":") ? f + ":" + this.ident() : f);
                    this.eat(",");
                  }
                }
              }
              else pats.push(this.unary());
            } while (this.eat("|"));
            if (this.at("if")) throw new Unsupported("match guard");
            this.want("=>");
            // `refuse "message"` (T9.11a) reads as a call no program can declare, so running it faults.
            const no = this.peek();
            if (no.k === "id" && no.v === "refuse" && this.peek(1)?.k === "str") {
              this.i += 2;
              arms.push({ pats, body: { k: "call", f: { k: "id", name: "refuse \"\"", line: no.line }, args: [], line: no.line } });
              this.eat(",");
              continue;
            }
            const body = this.at("{") && !this.objAhead() ? this.block() : this.expr();
            arms.push(binds ? { pats, body, binds } : { pats, body });
            this.eat(",");
          }
          return { k: "match", e, arms };
        }
        case "function": {
          this.i++;
          const name = this.peek().k === "id" ? this.ident() : "<fn>";
          return { k: "lambda", fn: this.fnDecl(name) };
        }
        // `new` is contextual: a binding may be named `new` (only `type T = new ..` uses it).
        case "await": case "this": case "typeof": case "yield":
          throw new Unsupported(t.v);
      }
      if (this.at("=>", 1)) {
        // x => body
        const name = this.ident();
        this.i++;
        const body = this.at("{") && !this.fieldListAhead() ? this.block() : this.expr();
        return { k: "lambda", fn: { name: "<lambda>", tparams: [], params: [{ name, ty: null, def: null, opt: false, rest: false }], ret: null, body, line: t.line, col: t.col } };
      }
      this.i++;
      return { k: "id", name: t.v, line: t.line, col: (t.col ?? 0) + 1 };
    }
    throw new Unsupported(`parse: unexpected ${t.v || t.k} at line ${t.line}`);
  }
}

const BUILTIN_SCALARS = new Set(["i32", "i64", "f32", "f64", "u8", "i8", "u16", "i16", "boolean", "string"]);
const STMT_KEYWORDS = new Set(["if", "else", "while", "for", "return", "const", "let", "match", "break", "continue"]);

export function parse(src: string): Stmt[] {
  return new Parser(lex(src)).program();
}
