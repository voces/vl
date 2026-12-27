# body.sh ROOT FILE...: for each file, adds a statement to its middle function's body, checks ROOT, prints time and what was walked and why; restores and checks again
export VL_COMPILER_WASM=${CW:-/tmp/c2c/dbg3.wasm} VL_CORE=new VL_CACHE_DIR=${CD:-/tmp/c2c/tc/c} VL_STD=/home/user/vl/std; cd /tmp/c2c/tc/p; root=$1; shift
for f in "$@"; do cp $f /tmp/c2c/tc/orig
python3 - $f <<'P'
import sys,re
p=sys.argv[1]; L=open(p).read().split('\n')
c=[i for i,l in enumerate(L) if re.match(r'(export )?function \w+\(.*\{$',l) or (l=='} {' ) or re.match(r'\).*\{$',l)]
if not c: print('no function in',p); sys.exit()
k=c[len(c)//2]; L.insert(k+1,'  const zzq = 1 + 2'); open(p,'w').write('\n'.join(L))
P
s=$(date +%s%N); VL_WALK_LOG=/tmp/c2c/tc/l vl check $root > /tmp/c2c/tc/o 2>&1; e=$(date +%s%N)
echo "=== $f $(( (e-s)/1000000 )) ms, walked $(grep -vc WHY /tmp/c2c/tc/l): $(grep -v WHY /tmp/c2c/tc/l | head -12 | tr '\n' ' ') $(grep -m1 Checked\\\|Found /tmp/c2c/tc/o)"
grep WHY /tmp/c2c/tc/l | cut -c1-420 | head -${N:-6}
cp /tmp/c2c/tc/orig $f; vl check $root >/dev/null 2>&1; done
