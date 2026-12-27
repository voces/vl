import sys,os,re,glob
old,new=sys.argv[1:3]; cut=int(sys.argv[3])
n=0;seen={}
for f in sorted(os.listdir(new+'/out')):
    if not f.endswith('.err'): continue
    try: a=open(old+'/out/'+f).read().split('\n')
    except: continue
    b=open(new+'/out/'+f).read().split('\n')
    pre=lambda s:re.sub(r'^tests/cases/\S+: error ','',s)
    a=[pre(x) for x in a if ': error [' in x];b=[pre(x) for x in b if ': error [' in x]
    if a==b: continue
    n+=1
    for x in b:
        if x not in a:
            k=re.sub(r"`[^`]*`|'[^']*'|\"[^\"]*\"|\d+",'_',x.split(' — ',1)[1] if ' — ' in x else x.split(';',1)[-1])[:60]
            seen.setdefault(k,[]).append((f[14:-7],x))
print(n)
for k,v in sorted(seen.items(),key=lambda z:-len(z[1])):
    print('##',len(v),k)
    for f,x in v[:int(sys.argv[4])]: print('  ',f[:60],x[:cut])
