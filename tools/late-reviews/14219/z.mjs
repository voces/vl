// values that go out at one type and come back at another it fits: the refusals here must be the engine's or a wider written type
import { readFileSync, writeFileSync } from "node:fs"; import { execFileSync } from "node:child_process";
const W=process.argv[3], b=process.argv[2]; const { load } = await import(`/tmp/w/${W}/runtime/loader.js`);
const src=`type Tree = { v: i32, kids: Tree[] }
type Li<T> = { v: T, next: Li<T> | null }
type Named = { n: string, a: i32 }
export function tree(): Tree { return { v: 1, kids: [{ v: 2, kids: [] }] } }
export function sum(t: Tree): i32 {
  let s = t.v
  for k in t.kids { s += sum(k) }
  return s
}
export function kids(t: Tree) { return t.kids }
export function first(t: Tree) { return t.kids[0] }
export function count(l: Tree[]): i32 { return l.length }
export function roCount(l: readonly Tree[]): i32 { return l.length }
export function li(): Li<string> { return { v: "a", next: { v: "b", next: null } } }
export function nextOf(l: Li<string>) { return l.next }
export function text(l: Li<string>): string { return l.v }
export function textN(l: Li<string> | null): string { return if l == null { "-" } else { l.v } }
export function named(): Named { return { n: "z", a: 3 } }
export function anon() { return { n: "y", a: 4 } }
export function takeN(x: Named): string { return x.n }
export function takeA(x: { n: string, a: i32 }): i32 { return x.a }
export function takeR(x: { a: i32, n: string }): i32 { return x.a }
export function takeL(x: { n: string }): string { return x.n }
export function nums() { return [1, 2, 3] }
export function ro(): readonly i32[] { return [4, 5] }
export function len(l: i32[]): i32 { return l.length }
export function lenR(l: readonly i32[]): i32 { return l.length }
export function lenRF(l: readonly (i32 | string)[]): i32 { return l.length }
export function maybe(k: i32): i32[] | null { return if k == 0 { null } else { [k] } }
export function lenN(l: i32[] | null): i32 { return if l == null { -1 } else { l.length } }
export function un(k: i32): { t: "p", a: i32 } | { t: "q", b: string } { return if k == 0 { { t: "p", a: 1 } } else { { t: "q", b: "w" } } }
export function onlyP(): { t: "p", a: i32 } { return { t: "p", a: 8 } }
export function takeU(x: { t: "p", a: i32 } | { t: "q", b: string }): string { return if x.t == "p" { "p" } else { x.b } }
export function takeP(x: { t: "p", a: i32 }): i32 { return x.a }
export let cur: Named = { n: "g", a: 0 }
export const all: Named[] = [cur]
export function takeAll(l: Named[]): i32 { return l.length }
export function box(k: i32): i32 | string | Named { return if k == 0 { 5 } else { if k == 1 { "s" } else { { n: "b", a: 1 } } } }
export function takeB(x: i32 | string | Named): string { return if x is i32 { "i" } else { if x is string { "s" } else { x.n } } }
`; writeFileSync(`/tmp/f208/z${b}.vl`,src);
try { execFileSync("/tmp/b/"+b,["build",`/tmp/f208/z${b}.vl`,"-o",`/tmp/f208/z${b}.wasm`],{stdio:"pipe"}) } catch(e){ console.log((e.stderr+"").slice(0,1500)); process.exit(1) }
const x=(await load(readFileSync(`/tmp/f208/z${b}.wasm`),{print:()=>{}})).exports;
const G={tree:()=>x.tree(),kid0:()=>x.first(x.tree()),kids:()=>x.kids(x.tree()),li:()=>x.li(),next:()=>x.nextOf(x.li()),end:()=>x.nextOf(x.nextOf(x.li())),named:()=>x.named(),anon:()=>x.anon(),nums:()=>x.nums(),ro:()=>x.ro(),may1:()=>x.maybe(1),may0:()=>x.maybe(0),un0:()=>x.un(0),un1:()=>x.un(1),onlyP:()=>x.onlyP(),cur:()=>x.cur,all:()=>x.all,b0:()=>x.box(0),b1:()=>x.box(1),b2:()=>x.box(2)};
for(const t of ["sum","count","roCount","text","textN","takeN","takeA","takeR","takeL","len","lenR","lenRF","lenN","takeU","takeP","takeAll","takeB"]) console.log(t+": "+Object.keys(G).map(g=>{let v;try{v=G[g]()}catch(e){return g+"!"+e.message.slice(0,40)} try{return g+"="+x[t](v)}catch(e){return e.constructor.name=="VlLoadError"?"":g+"=TRAP"}}).filter(s=>s).join(" "));
