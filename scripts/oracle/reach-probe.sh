#!/bin/bash
# usage: reach.sh <out-dir> [files...]   (default: the four corpus dirs)
O=$1; shift; mkdir -p $O/c $O/o
PW=/home/user/vl/.claude/worktrees/probe
V=$PW/scripts/vl-host/target/release/vl; W=${PROBE_WASM:-$PW/build/vl-compiler.wasm}
cd /home/user/vl
if [ $# -gt 0 ]; then printf '%s\n' "$@" > $O/files; else find tests/cases/closures tests/cases/functions tests/cases/lists tests/cases/records -name '*.vl' | sort > $O/files; fi
one() { k=$(echo "$1" | tr / _)
  VL_PLACE_SIG=1 timeout 120 $V build --compiler "$W" "$1" -o /dev/null 2>&1 | grep -a 'sitedump' | sed 's/.*sitedump //' > "$O/c/$k"
  [ "$SKIP_ORACLE" = 1 ] || VL_ORACLE_VALTRACE=1 timeout 60 node $PW/scripts/oracle/oracle.ts run "$1" 2>&1 >/dev/null | grep -a '^valtrace' | sed 's/^valtrace //' | sort -u > "$O/o/$k"
  echo "${PIPESTATUS[0]}" > /dev/null; }
export -f one; export V W PW O SKIP_ORACLE
xargs -P 4 -I{} bash -c 'one "$@"' _ {} < $O/files 2>/dev/null
python3 - "$O" <<'PY'
import os,sys
O=sys.argv[1]
SRC={}
for f in open(O+'/files'):
    f=f.strip(); SRC[f.replace('/','_')]=open(f if f.startswith('/') else '/home/user/vl/'+f).read().split('\n')
traced=checked=opaque=unplaced=miss=progs=0; misses=[]
for k in sorted(os.listdir(O+'/o')):
    tr=[l.split() for l in open(O+'/o/'+k) if l.strip()]
    if not tr: continue
    progs+=1
    dump={}
    if os.path.exists(O+'/c/'+k):
        for l in open(O+'/c/'+k):
            p=l.split()
            if p: dump.setdefault(p[0],set()).update(p[1:])
    import re as _re
    def norm(m): return _re.sub(r'\$m\d+$','',m)
    for s_ in dump: dump[s_]={norm(m) for m in dump[s_]}
    # an adapter lambda at a token whose own call is dumped stands for that call's members
    changed=True
    while changed:
        changed=False
        for s_,ms in dump.items():
            for m in list(ms):
                if m.startswith('lam:'):
                    key=m[4:]
                    if key in dump and key!=s_:
                        new=dump[key]-ms
                        if new: ms|=new; changed=True
    for site,callee in tr:
        callee=norm(callee)
        traced+=1
        if site not in dump: unplaced+=1
        elif '?' in dump[site]: opaque+=1
        elif callee in dump[site]: checked+=1
        else: miss+=1; misses.append(f"{k} {site} {callee} setOf={{{','.join(sorted(dump[site]))}}}")
print(f"programs-with-value-calls={progs} traced-pairs={traced} in-setOf={checked} opaque={opaque} unplaced={unplaced} MISS={miss}")
for m in misses: print("MISS", m)
PY
