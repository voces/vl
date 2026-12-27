# why.py WORKTREE: makes a scratch worktree of vl write to VL_WALK_LOG why a module is walked (lines with WHY)
import sys
b=sys.argv[1]+'/compiler/core/'
def ed(p,*rs):
    s=open(b+p).read()
    for a,c in rs:
        if s.count(a)!=1: print('no match in',p,':',a[:60]); continue
        s=s.replace(a,c)
    open(b+p,'w').write(s)
ed('saved.vl',('  if o.why != "" { return null }\n  for name in o.inner','  if o.why != "" {\n    run.walked["WHY " + m.key + ": " + o.why] = true\n    return null\n  }\n  for name in o.inner'),
 ('    if file == null { return null }\n','    if file == null {\n      run.walked["WHY " + m.key + ": rests on " + key] = true\n      return null\n    }\n'),
 ('|| markOfFile(run.ts, file) != mark {','|| markOfFile(run.ts, file) != mark {\n      run.walked["WHY " + home.key + ": rested on " + key + (if run.whole.has(key) { " whole" } else { "" })] = true'))
ed('reuse.vl',('    if run.sought.has(m.key) { continue }','    if run.sought.has(m.key) {\n      run.walked["WHY " + m.key + ": sought"] = true\n      continue\n    }'),
 ('    if answerNow(run, q) != q.says || !isOver(run, q) { return false }','    if answerNow(run, q) != q.says || !isOver(run, q) {\n      if t.whole { run.walked["WHY " + t.m.key + ": answer " + q.key + " WAS " + q.says + " NOW " + answerNow(run, q)] = true }\n      return false\n    }'))
ed('known_funcs.vl',('{ w.run.sought[maker] = true }','{\n          w.run.sought[maker] = true\n          w.run.walked["WHY SOUGHT " + n.name + " by " + w.i.key + " of " + maker + " maker " + (if by == null { "null" } else { by.key })] = true\n        }'),
 ('    w.run.lost = true\n','    w.run.lost = true\n    w.run.walked["WHY LOST " + n.name] = true\n'))

s=open(b+'reuse.vl').read(); i=s.index('function stillSays('); j=s.index('function isSettledByText'); k=s.index('): boolean {',s.index('function take(')); l=s.index('// The instance of this build that `o` becomes')
import re
n=[0]
def mark(t,v):
    def f(m):
        n[0]+=1
        return m.group(1)+'{\n run.walked["WHY EXIT %d " + (%s)] = true\n return false\n}'%(n[0],v)
    return re.sub(r'(if [^\n]*?)\{ return false \}',f,t)
s=s[:i]+mark(s[i:j],'t.m.key + " " + o.key + " " + q.key')+s[j:k]+mark(s[k:l],'m.key')+s[l:]
open(b+'reuse.vl','w').write(s)
s=open(b+'saved.vl').read()
i=s.index('export function readModule(')
h,t=s[:i],s[i:]
n=[0]
def f(m):
    n[0]+=1
    return m.group(1)+'{\n run.walked["WHY READ %d " + m.key] = true\n return null\n}'%n[0]
t=re.sub(r'(if [^\n]*?)\{ return null \}',f,t)
open(b+'saved.vl','w').write(h+t)
ed('reuse.vl',('  const bytes = b.saved.modules[m.key]\n','  const bytes = b.saved.modules[m.key]\n  if bytes == null { run.walked["WHY NO FILE " + m.key + " open " + run.open] = true }\n'))
ed('known_funcs.vl',('"WHY LOST " + n.name','"WHY LOST " + n.name + " open " + w.run.open + " by " + w.i.key + (if w.run.makes.has(n.name) { " has maker" } else { "" })'))
