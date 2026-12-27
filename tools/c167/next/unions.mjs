import { readFileSync, writeFileSync } from "node:fs"; import { execFileSync } from "node:child_process";
const { load } = await import("/home/user/base15/runtime/loader.js");
const b=process.argv[2];
const M={ i:["i32","5","i5","\"i\\{x}\""], f:["f64","1.5","f1.5","\"f\\{x}\""], b:["boolean","true","btrue","\"b\\{x}\""], s:["string","\"q\"","sq","\"s\\{x}\""],
 a:["{ a: i32 }","{ a: 1 }","a1","\"a\\{x.a}\""], c:["{ c: i32 }","{ c: 2 }","c2","\"c\\{x.c}\""], l:["i32[]","[3]","l3","\"l\\{x[0]}\""], m:["Map<string, i32>","mp()","m1","\"m\\{x[\"k\"] ?? 0}\""], n:["null","null","n","\"n\""] };
const K=Object.keys(M), U=[]; for(let i=0;i<K.length;i++){ if(K[i]!="n")U.push([K[i]]); for(let j=i+1;j<K.length;j++){U.push([K[i],K[j]]); for(let k=j+1;k<K.length;k+=2)U.push([K[i],K[j],K[k]]);} }
// i32 beside f64 is one number type's question; leave it out
const V=U.filter(u=>!(u.includes("i")&&u.includes("f")));
let src='function mp() { const m: Map<string, i32> = Map()\n m["k"] = 1\n return m }\n';
V.forEach((u,i)=>{ const t=u.map(k=>M[k][0]).join(" | ");
 u.forEach(k=>src+=`export function g${i}_${k}(): ${t} { return ${M[k][1]} }\n`);
 src+=`export function t${i}(x: ${t}): string {\n`; u.forEach((k,j)=>{ src+= j==u.length-1? ` return ${M[k][3]}\n` : ` if ${k=="n"?"x == null":"x is "+M[k][0]} { return ${M[k][3]} }\n`}); src+="}\n"; });
writeFileSync(`/tmp/f208/u${b}.vl`,src);
try { execFileSync("/tmp/b/"+b,["build",`/tmp/f208/u${b}.vl`,"-o",`/tmp/f208/u${b}.wasm`],{stdio:"pipe"}) } catch(e){ console.log((e.stderr+"").slice(0,1500)); process.exit(1) }
const x=(await load(readFileSync(`/tmp/f208/u${b}.wasm`),{print:()=>{}})).exports;
const c={}; const ex={};
V.forEach((u,i)=>u.forEach(k=>{ const v=x[`g${i}_${k}`](); V.forEach((w,j)=>{ let r; try{r=x[`t${j}`](v)}catch(e){r=e.constructor.name}
 const fits=u.every(z=>w.includes(z)||z=="n")&&w.includes(k); const kind=(fits?"fits ":"unfit ")+(r==M[k][2]?"right":/Error$/.test(r)?r:"WRONG");
 c[kind]=(c[kind]??0)+1; (ex[kind]??=[]).push(`${u.join("|")}:${k}>${w.join("|")}=${r}`)}) }));
const all={}; for(const k in ex) for(const e of ex[k]) all[e.split("=")[0]]=k; writeFileSync(`/tmp/f208/u${b}.json`,JSON.stringify(all));
