import { readFileSync, writeFileSync } from "node:fs"; import { execFileSync } from "node:child_process";
const d=JSON.parse(readFileSync("pairs.out","utf8")); const bad=new Set(d.filter(x=>x.severity=="error").map(x=>x.line)); const at=JSON.parse(readFileSync("pairs.json")); const out=JSON.parse(readFileSync("c1.n.json"));
const L=readFileSync("pairs.vl","utf8").split("\n"); const drop=new Set(at.filter(a=>bad.has(a[0])).map(a=>a[0])); writeFileSync("ok.vl",L.filter((_,i)=>!drop.has(i+1)).join("\n"));
let r; try { r=execFileSync("/tmp/b/c1.n",["run","ok.vl"],{stdio:"pipe",maxBuffer:1e8})+"" } catch(e){ console.log("run",(e.stderr+"").slice(0,800)); r=e.stdout+"" }
const say=new Map(r.trim().split("\n").map(l=>[l.split(" ")[0],l.split(" ").slice(1).join(" ")]));
let same=0,ref=[],wrong=[],extra=[],refok=0;
for(const [ln,k,self] of at){ const js=self?out[k.split(">")[0]+"="]:out[k]; const ok=!bad.has(ln);
 if(ok){ if(js===undefined||(js+"").startsWith("refused"))ref.push(k); else if(js===say.get(k))same++; else wrong.push(k+": js "+js+" vl "+say.get(k)); }
 else if(js===undefined)refok++; else extra.push(k+"="+js); }
console.log({pairs:at.length,same,refok,ref:ref.length,wrong:wrong.length,extra:extra.length}); console.log("REFUSED THOUGH FITS",ref.join(" ").slice(0,1500)); console.log("WRONG",wrong.join("; ").slice(0,600)); console.log("EXTRA",extra.join(" ").slice(0,1800));
