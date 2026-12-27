# edits.py VL TOOL REPO SEED COUNT SEEDS: random edits of repo programs; each build that may take from the last one
# against one from nothing, bytes and words. Prints what differs, and counts what was built.
import os,random,re,shutil,subprocess,sys,glob,tempfile
from concurrent.futures import ThreadPoolExecutor
vl,tool,repo,seed,count=sys.argv[1],sys.argv[2],sys.argv[3],int(sys.argv[4]),int(sys.argv[5])
kinds="functions closures modules unions generics match arrays lists narrowing maps objects methods inference records known start-order".split()
files=[f for k in kinds for f in glob.glob(f"{repo}/tests/cases/{k}/**/*.vl",recursive=True) if os.path.getsize(f)<9000]
base=tempfile.mkdtemp()
seeds=sys.argv[6]  # the `seed` folder of a VL_CACHE_DIR that has built something with TOOL
def build(d,main,out,cache):
    e=dict(os.environ,VL_CORE="new",VL_COMPILER_WASM=tool)
    for k in("VL_NO_CACHE","VL_STD"):e.pop(k,None)
    # A folder with the compiled compiler only, so that no build compiles that again.
    own=cache or tempfile.mkdtemp(dir=base)
    if not os.path.exists(own+"/seed"):
        os.makedirs(own,exist_ok=True);os.symlink(seeds,own+"/seed")
    e.update(VL_COMPILE_CACHE="1",VL_CACHE_DIR=own)
    r=subprocess.run([vl,"build",main,"-o",out],cwd=d,env=e,capture_output=True,text=True,timeout=120)
    if not cache:shutil.rmtree(own)
    b=open(f"{d}/{out}","rb").read() if r.returncode==0 else b""
    return r.returncode,b,re.sub(r"\S*\.wasm.*|vl: compile gc.*","",r.stdout+r.stderr)
def edit(t,r):
    L=t.split("\n");k=r.randrange(7);i=r.randrange(len(L))
    if k==0:
        m=list(re.finditer(r"\b\d+\b",t))
        if m:x=r.choice(m);return t[:x.start()]+str(r.randrange(9))+t[x.end():]
    if k==1:
        m=list(re.finditer(r"\b(i32|f64|string|boolean|i64)\b",t))
        if m:x=r.choice(m);return t[:x.start()]+r.choice(["i32","f64","string","i64"])+t[x.end():]
    if k==2:del L[i];return "\n".join(L)
    if k==3:L.insert(i,L[r.randrange(len(L))]);return "\n".join(L)
    if k==4:
        m=list(re.finditer(r"=> ?([^\n{},()]+)",t))
        if m:x=r.choice(m);return t[:x.start(1)]+r.choice(["1","\"s\"","null","1.5","[1]"])+t[x.end(1):]
    if k==5:
        m=list(re.finditer(r" [-+*<>] ",t))
        if m:x=r.choice(m);return t[:x.start()]+" "+r.choice("+-*<>")+" "+t[x.end():]
    if k==6:
        m=list(re.finditer(r": [A-Za-z0-9]+(?= ?[=,)])",t))
        if m:x=r.choice(m);return t[:x.start()]+t[x.end():]
    return t+"\nprint(1)\n"
def run(n):
    r=random.Random(f"{seed}/{n}");f=r.choice(files);d=f"{base}/{n}";os.makedirs(d)
    names=[os.path.basename(f)]+[os.path.basename(g) for g in glob.glob(os.path.dirname(f)+"/*.vl") if re.search(r'"\./'+re.escape(os.path.basename(g)[:-3])+'"',open(f).read())]
    for x in names:shutil.copy(os.path.dirname(f)+"/"+x,d)
    first={x:open(f"{d}/{x}").read() for x in names};good=0;bad=[]
    for s in range(7):
        if s:
            x=r.choice(names);p=f"{d}/{x}";t=open(p).read()
            open(p,"w").write(first[x] if r.random()<.35 else edit(t,r))
        a=build(d,names[0],"a.wasm",d+"/c");b=build(d,names[0],"b.wasm",None)
        good+=a[0]==0
        if a!=b:
            shutil.copytree(d,f"{d}.{s}",ignore=shutil.ignore_patterns("c"));bad.append(f"DIFF {f} step {s} {d}.{s} rc {a[0]} {b[0]}")
    shutil.rmtree(d);return good,bad
g=0;t=0
with ThreadPoolExecutor(4) as ex:
    for a,b in ex.map(run,range(count)):
        g+=a;t+=7
        for x in b:print(x,flush=True)
print(f"{t} builds, {g} gave a file")
