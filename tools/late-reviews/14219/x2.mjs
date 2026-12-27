import { readFileSync } from "node:fs"; import { execFileSync } from "node:child_process";
const { load } = await import("/tmp/w/c1/runtime/loader.js");
// type, two values, reader (gives text)
const L=(m)=>m.map(([v,s])=>`if x == ${v} { return ${s} }`).join("\n ");
const T={
 ab:['"a" | "b"',['"a"','"b"'],'if x == "a" { return "A" }\n return "B"'],
 abc:['"a" | "b" | "c"',['"c"'],'if x == "a" { return "A" }\n if x == "b" { return "B" }\n return "C"'],
 abn:['"a" | "b" | null',['null','"b"'],'if x == null { return "N" }\n if x == "a" { return "A" }\n return "B"'],
 abcn:['"a" | "b" | "c" | null',['"c"'],'if x == null { return "N" }\n return x'],
 sn:['string | null',['"zz"','null'],'return x ?? "N"'],
 i12:['1 | 2',['2'],'if x == 1 { return "1" }\n return "2"'],
 i12n:['1 | 2 | null',['2','null'],'if x == null { return "N" }\n if x == 1 { return "1" }\n return "2"'],
 in_:['i32 | null',['77','null'],'if x == null { return "N" }\n return "i"'],
 fn_:['f64 | null',['7.5'],'if x == null { return "N" }\n return "f"'],
 ln_:['i64 | null',['8'],'if x == null { return "N" }\n return "l"'],
 bn:['boolean | null',['true','null'],'if x == null { return "N" }\n return if x { "t" } else { "f" }'],
 abi:['"a" | "b" | i32',['5','"b"'],'if x is i32 { return "i" }\n if x == "a" { return "A" }\n return "B"'],
 cdi:['"c" | "d" | i32',['"c"'],'if x is i32 { return "i" }\n if x == "c" { return "C" }\n return "D"'],
 a1:['"a" | 1',['1','"a"'],'if x == 1 { return "1" }\n return "a"'],
 b2:['"b" | 2',['2','"b"'],'if x == 2 { return "2" }\n return "b"'],
 is:['i32 | string',['9','"q"'],'if x is i32 { return "i" }\n return "s"'],
 bs:['boolean | string',['true'],'if x is boolean { return "b" }\n return "s"'],
 i12s:['1 | 2 | string',['2','"q"'],'if x is string { return "s" }\n if x == 1 { return "1" }\n return "2"'],
 rab:['{ k: "a" | "b" }',['{ k: "a" }'],'if x.k == "a" { return "A" }\n return "B"'],
 rabc:['{ k: "a" | "b" | "c" }',['{ k: "c" }'],'return x.k'],
 rs:['{ k: string }',['{ k: "zz" }'],'return x.k'],
 rx:['{ x: i32 }',['{ x: 1 }'],'return "x" + (if x.x > 0 { "+" } else { "-" })'],
 ry:['{ y: i32 }',['{ y: 2 }'],'return "y" + (if x.y > 0 { "+" } else { "-" })'],
 rb:['{ x: boolean }',['{ x: true }'],'return if x.x { "t" } else { "f" }'],
 r12:['{ x: 1 | 2 }',['{ x: 2 }'],'return if x.x == 1 { "1" } else { "2" }'],
 rn:['{ x: i32 } | null',['{ x: 1 }','null'],'return if x == null { "N" } else { "r" }'],
 ryn:['{ y: i32 } | null',['{ y: 1 }'],'return if x == null { "N" } else { "r" }'],
 u1:['{ t: "p", a: i32 } | { t: "q", b: i32 }',['{ t: "q", b: 1 }'],'return if x.t == "p" { "p" } else { "q" }'],
 lab:['("a" | "b")[]',['["a"]'],'return if x[0] == "a" { "A" } else { "B" }'],
 ls:['string[]',['["zz"]'],'return x[0]'],
 li:['i32[]',['[3]'],'return "li"'],
 lb:['boolean[]',['[true]'],'return if x[0] { "t" } else { "f" }'],
 l12:['(1 | 2)[]',['[2]'],'return if x[0] == 1 { "1" } else { "2" }'],
 lu:['UserId[]',['[4 as UserId]'],'return "u"'],
 uid:['UserId',['4 as UserId'],'return "u"'],
 oid:['OrderId',['4 as OrderId'],'return "o"'],
 uidn:['UserId | null',['4 as UserId'],'return "u?"'],
 msi:['Map<string, i32>',['mi()'],'return "msi"'],
 mss:['Map<string, "a" | "b">',['ms()'],'const g = x["k"]\n if g == "a" { return "A" }\n return "B"'],
 mst:['Map<string, string>',['mt()'],'return x["k"] ?? "N"'],
 fi:['() => i32',['() => 1'],'return if x() == 1 { "1" } else { "other" }'],
 fs:['() => string',['() => "s"'],'return x()'],
 fab:['() => "a" | "b"',['() => "a"'],'return if x() == "a" { "A" } else { "B" }'],
 fin:['(() => i32) | null',['() => 1'],'return if x == null { "N" } else { "1" }'],
 fsn:['(() => string) | null',['() => "s"'],'return if x == null { "N" } else { x() }'],
 fabn:['(() => "a" | "b") | null',['() => "b"'],'return if x == null { "N" } else { if x() == "a" { "A" } else { "B" } }'],
 fstr:['(() => i32) | string',['() => 1','"q"'],'return if x is string { "s" } else { "f" }'],
 rf:['{ f: () => i32 }',['{ f: () => 1 }'],'return if x.f() == 1 { "1" } else { "other" }'],
 rfs:['{ f: () => string }',['{ f: () => "s" }'],'return x.f()'],
 f64l:['f64[]',['[1.5]'],'return "fl"'],
 set:['Set<string>',['st()'],'return "set"'],
};
const pre='type UserId = new i32\ntype OrderId = new i32\nfunction mi() { const m: Map<string, i32> = Map()\n m["k"] = 1\n return m }\nfunction ms() { const m: Map<string, "a" | "b"> = Map()\n m["k"] = "a"\n return m }\nfunction mt() { const m: Map<string, string> = Map()\n m["k"] = "zz"\n return m }\nfunction st() { const m: Set<string> = Set()\n m.add("k")\n return m }\n';
const only=process.argv[4]?.split(",");
const N=Object.keys(T).filter(k=>!only||!only.includes(k));
let src=pre; for(const k of N){const[t,vs,r]=T[k]; vs.forEach((v,i)=>src+=`export function g_${k}${i}(): ${t} { return ${v} }\n`); src+=`export function t_${k}(x: ${t}): string {\n ${r}\n}\n`}
const b=process.argv[2]; const { writeFileSync }=await import("node:fs"); const f=`/tmp/f208/${b}.vl`; writeFileSync(f,src);
try { execFileSync("/tmp/b/"+b,["build",f,"-o",`/tmp/f208/${b}.wasm`],{stdio:"pipe"}) } catch(e){ console.log((e.stderr+"").slice(0,1500)); process.exit(1) }
const x=(await load(readFileSync(`/tmp/f208/${b}.wasm`),{print:()=>{}})).exports;
const out={};
for(const g of N) T[g][1].forEach((v,i)=>{ let val; try{val=x[`g_${g}${i}`]()}catch(e){out[`${g}${i} give`]="GIVE "+e.message.slice(0,60);return}
 for(const t of N){ let r; try{r=x[`t_${t}`](val)}catch(e){ r=e.constructor.name=="VlLoadError"?"refused":"trap"; if(t==g) r+=" "+e.message.slice(0,90)}
  if(t==g) out[`${g}${i}=`]=r; else if(r!="refused") out[`${g}${i}>${t}`]=r; } });
writeFileSync(`/tmp/f208/${b}.json`,JSON.stringify(out)); console.log(b,Object.keys(out).length);
let s2=src+"function say(a: string, b: string) { print(a + \" \" + b) }\n"; const at=[]; for(const g of N) T[g][1].forEach((v,i)=>{ for(const t of N){ s2+=`say("${g}${i}>${t}", t_${t}(g_${g}${i}()))\n`; at.push([s2.split("\n").length-1,`${g}${i}>${t}`,t==g]);}}); writeFileSync(`/tmp/f208/pairs.vl`,s2); writeFileSync(`/tmp/f208/pairs.json`,JSON.stringify(at));
