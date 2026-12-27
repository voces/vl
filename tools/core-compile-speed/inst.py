# inst.py IN.wat OUT.wat : counts bytes made per function (wasmtime sizes); helpers charge the caller; also bytes under each core function, inclusive
import re,sys,json
src=open(sys.argv[1]).read().split('\n')
SZ={'i8':1,'i16':2,'i32':4,'f32':4,'i64':8,'f64':8,'v128':16}
S=[];E=[]
tre=re.compile(r'^\s*\(type (?:\$\S+ )?\(;(\d+);\)')
nt=0
sizes={};elem={}
for l in src:
    m=tre.match(l)
    if not m:
        if l.startswith('  (func'):break
        continue
    i=int(m[1])
    if '(struct' in l:
        o=8
        for f in re.findall(r'\(field (?:\$\S+ )?((?:\(mut )?(?:\([^()]*\)|\w+))',l):
            f=f.replace('(mut ','');s=SZ.get(f.strip(' ()').split()[0] if not f.startswith('(ref') else 'r',4)
            o=(o+s-1)//s*s+s
        sizes[i]=(o+15)//16*16
    elif '(array' in l:
        f=re.search(r'\(array (?:\(mut )?(\([^()]*\)|\w+)',l)[1]
        elem[i]=SZ.get(f,4)
out=[];names=[];cur=None
isown=lambda n:'@' in n and '@std:' not in n
fre=re.compile(r'^  \(func \$(\S+)')
ids={}
def fid(n):
    if n not in ids: ids[n]=len(ids);names.append(n)
    return ids[n]
nre=re.compile(r'^(\s+)(struct\.new|struct\.new_default|array\.new|array\.new_default|array\.new_fixed) (\d+)(?: (\d+))?$')
cre=re.compile(r'^(\s+)(return_)?call (\$\S.*|\d+)$')
end=max(i for i,l in enumerate(src) if l.startswith('  )'))
infn=False
for k,l in enumerate(src):
    if l.startswith('  (func '):
        g=fre.match(l);cur=g[1] if g else 'anon'+str(k);own=isown(cur);me=fid(cur);infn=True;out.append(l);continue
    if l=='  )': infn=False
    if not infn: out.append(l);continue
    m=nre.match(l)
    if m:
        sp,op,t,n=m[1],m[2],int(m[3]),m[4]
        who=f'i32.const {me}' if own else 'global.get $cur'
        if op.startswith('struct'): out+= [f'{sp}i32.const {sizes[t]}',f'{sp}{who}',f'{sp}call $note']
        elif op=='array.new_fixed': out+=[f'{sp}i32.const {(12+int(n)*elem[t]+15)//16*16}',f'{sp}{who}',f'{sp}call $note']
        else: out+=[f'{sp}i32.const {elem[t]}',f'{sp}{who}',f'{sp}call $noteArr']
        out.append(l);continue
    m=cre.match(l)
    if m:
        sp,r,c=m[1],m[2],m[3].lstrip('$')
        if not isown(c):
            if own: out+=[f'{sp}i32.const {me}',f'{sp}global.set $cur']
            out.append(l);continue
        if own and '@core/' in c:
            f=fid(c);out+=[f'{sp}i32.const {f}',f'{sp}call $enter',f'{sp}call ${c}',f'{sp}i32.const {f}',f'{sp}call $leave']
            if r: out.append(sp+'return')
            continue
    out.append(l)
N=len(ids)+100
while out and out[-1]!=')':out.pop()
out.pop()
out.append(f'''  (type $c64 (array (mut i64)))
  (global $cur (mut i32) i32.const 0) (global $tot (mut i64) i64.const 0)
  (global $own (ref $c64) (array.new_default $c64 (i32.const {N}))) (global $inc (ref $c64) (array.new_default $c64 (i32.const {N})))
  (global $dep (ref $c64) (array.new_default $c64 (i32.const {N}))) (global $sta (ref $c64) (array.new_default $c64 (i32.const {N}))) (global $num (ref $c64) (array.new_default $c64 (i32.const {N})))
  (func $note (param i32 i32) (global.set $tot (i64.add (global.get $tot) (i64.extend_i32_u (local.get 0))))
    (array.set $c64 (global.get $own) (local.get 1) (i64.add (array.get $c64 (global.get $own) (local.get 1)) (i64.extend_i32_u (local.get 0)))))
  (func $noteArr (param i32 i32 i32) (result i32) (call $note (i32.and (i32.add (i32.mul (local.get 0) (local.get 1)) (i32.const 27)) (i32.const -16)) (local.get 2)) (local.get 0))
  (func $enter (param i32) (array.set $c64 (global.get $num) (local.get 0) (i64.add (array.get $c64 (global.get $num) (local.get 0)) (i64.const 1)))
    (if (i64.eqz (array.get $c64 (global.get $dep) (local.get 0))) (then (array.set $c64 (global.get $sta) (local.get 0) (global.get $tot))))
    (array.set $c64 (global.get $dep) (local.get 0) (i64.add (array.get $c64 (global.get $dep) (local.get 0)) (i64.const 1))))
  (func $leave (param i32) (array.set $c64 (global.get $dep) (local.get 0) (i64.sub (array.get $c64 (global.get $dep) (local.get 0)) (i64.const 1)))
    (if (i64.eqz (array.get $c64 (global.get $dep) (local.get 0))) (then (array.set $c64 (global.get $inc) (local.get 0) (i64.add (array.get $c64 (global.get $inc) (local.get 0)) (i64.sub (global.get $tot) (array.get $c64 (global.get $sta) (local.get 0))))))))
  (func (export "zzOwn") (param i32) (result i64) (array.get $c64 (global.get $own) (local.get 0)))
  (func (export "zzInc") (param i32) (result i64) (array.get $c64 (global.get $inc) (local.get 0)))
  (func (export "zzNum") (param i32) (result i64) (array.get $c64 (global.get $num) (local.get 0)))
)''')
open(sys.argv[2],'w').write('\n'.join(out));json.dump(names,open(sys.argv[2]+'.names','w'))
