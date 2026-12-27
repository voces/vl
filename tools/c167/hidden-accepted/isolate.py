import json,re,subprocess,os,sys
root='/tmp/s5/iso/'; H=sys.argv[1]
files=sorted({l.split('\t')[1] for l in open('/tmp/s5/M')})
def chk(core,fs):
    e=dict(os.environ,VL_CORE=core,VL_COMPILER_WASM='/tmp/c167/G.wasm')
    r=subprocess.run([H,'check','--batch','--json','--skip-imports']+fs,cwd=root,env=e,capture_output=True,text=True)
    return {j['file']:[d for d in j['diagnostics'] if d['severity']=='error'] for j in map(json.loads,filter(None,r.stdout.split('\n')))}
for f in files:
    s=open(root+f).read()
    s=re.sub(r'^(type \w+ = )\d+\.\d+( \| \d+\.\d+)+',r'\1f64',s,flags=re.M)
    open(root+f,'w').write(s)
live=files
for rnd in range(6):
    a=chk('new',live); go=[]
    for f in live:
        L=open(root+f).read().split('\n'); own=[d for d in a.get(f,[]) if d['file']==f]
        if own:
            for d in own:
                if d['line']-1<len(L): L[d['line']-1]=''
            open(root+f,'w').write('\n'.join(L)); go.append(f)
    live=go
    print('round',rnd,'still',len(live),file=sys.stderr)
    if not live: break
n=chk('new',files); o=chk('old',files)
k=0
for f in files:
    if not n.get(f) and o.get(f):
        k+=1
        d=o[f][0]; print(f[12:],d['line'],len(o[f]),d['message'][:140],sep='\t')
print(k,'accepted;',sum(1 for f in files if not n.get(f) and not o.get(f)),'clean on both;',sum(1 for f in files if n.get(f)),'unsettled',file=sys.stderr)
