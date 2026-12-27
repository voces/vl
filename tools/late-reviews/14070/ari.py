# Each piece of arithmetic at each number type, un-annotated / generic / written: named against plain.
import sys,concurrent.futures as cf,collections,re,num
num.B=sys.argv[1]
full=[(b,t,g) for b in ['return '+a for a in num.ARI]+num.STM for t in 'ILFG' for g in 'ugw']
def src(b,t,g,lib):
    ty={'I':'i32','L':'i64','F':'f64','G':'f32'}[t]; w=t+'1' if lib=='' else ty
    h={'u':'(x)','g':'<T>(x: T)','w':f'(x: {w})'}[g]
    imp=(f'{t}1, ' if lib=='' and g=='w' else '')+f'mk{t}1'
    return f'import {{ {imp} }} from "./{lib}{t}1"\nfunction a{h} {{ {b} }}\nconst v = mk{t}1()\nprint("\\{{a(v)}} \\{{a(mk{t}1())}}")\n'
def one(i):
    b,t,g=full[i]; r=[]
    for lib in ('','pl'):
        f=f'r/e{i}{lib}.vl'; open(f,'w').write(src(b,t,g,lib)); r.append(num.sh(f))
    return i,r
st=collections.Counter()
with cf.ThreadPoolExecutor(4) as ex:
    for i,(a,b) in ex.map(one,range(len(full))):
        ea,eb=num.errs(a),num.errs(b); 
        k='both refused' if ea and eb else 'ONE' if ea or eb else 'same' if a==b else 'DIFF'
        st[k]+=1
        if k in('ONE','DIFF'): print(i,k,full[i][1:],full[i][0].replace('\n',';')[:70],'|',(ea or [a.strip()[-60:]])[0][:110],'|',(eb or [b.strip()[-60:]])[0][:110])
print(dict(st))
