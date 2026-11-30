import sys, collections, re, json
raw = sys.argv[1]
rows = []
for line in open(raw, errors="replace"):
    if not line.startswith("[tyat] "): continue
    path, _, body = line.rstrip("\n")[7:].partition(": ")
    f = body.split("\t")
    if f[0] != "row" or len(f) < 14: continue
    d = dict(cls=f[1], kind=f[2], decl=f[3], hole=f[4], line=f[5], n=f[6], k=f[7], key=f[8], path=path)
    for x in f[9:]:
        a, _, b = x.partition("=")
        d[a] = b
    rows.append(d)
TV = re.compile(r'(^|[^A-Za-z0-9_$.])(_|[A-Z][0-9]?)($|[^A-Za-z0-9_])')
def isopen(t): return t != "-" and bool(TV.search(t))
def members(t):
    return set(x.strip() for x in t.split("|")) if "=>" not in t and "{" not in t else {t}
LIT = {"NumLit","StrLit","BoolLit","NullLit","CharLit"}
def mech(d):
    g,s,e,m,r = d.get("gen","-"),d.get("sub","-"),d.get("elab","-"),d.get("mono","-"),d.get("read","-")
    c = d["cls"]
    so = c.startswith("So"); sc = c.startswith("Sc")
    eo = isopen(e); mo = isopen(m)
    if "Msplit" in c: return "X mono split: two clones of a node in one key differ"
    if " dead" in c: return "N dead arm at this instance (excluded: no instance type)"
    if " repkey" in c: return "R storage-entry key ($rep.): parameter row is the entry's (by design)"
    if " narrowed" in c and sc and e != "-" and not eo and e != s: return "C7 narrowed read: template narrows to the test type, instance reads another"
    if so:
        if e != "-" and not eo: return "A1 unnamed hole: subst open, elab closes" + (" (mono agrees)" if m==e else (" (mono open)" if mo else ""))
        if m != "-" and not mo: return "A2 unnamed hole: subst open, mono clone closes, elab open/absent"
        return "A3 unnamed hole: subst open, no producer closes"
    if sc:
        if e != "-" and eo and (m == "-" or mo): return "B1 elab open, subst closed (subst right)"
        if m != "-" and mo and (e == "-" or e == s): return "B2 mono clone open, subst closed = elab (subst right)"
        if e != "-" and not eo and e != s:
            if e == "never": return "C1 narrowing: dead arm, elab never"
            if d["kind"] in LIT: return "C2 literal typed by its instance context (elab), template's own"
            if d["kind"] in ("ObjLit","ArrayLit"): return "C3 composite literal built at another row (BUILT)"
            if members(e) < members(s): return "C4 narrowing: elab a sub-union of subst"
            if not isopen(g) and g == s: return "C5 template column holds a settled type, instance differs"
            return "C6 closed/closed other"
        if m != "-" and not mo and m != s: return "D mono clone closed, differs from subst"
        if r != "-" and r != s: return "E reader elabNodeTy differs from subst (record agrees)"
    return "Z other " + c
G = collections.defaultdict(list)
for d in rows: G[mech(d)].append(d)
def origin(p):
    if "/distilled/cells/" in p: return "cells"
    if "/distilled/named/" in p: return "named"
    if p.startswith("tests/cases/"): return "cases/" + p.split("/")[2]
    return "other"
for name, ds in sorted(G.items()):
    files = set(d["path"] for d in ds)
    print(f"{len(ds):7d} pairs {len(files):5d} files  {name}")
    print("        hole/tyargs:", dict(collections.Counter(d['hole'] for d in ds)), " kinds:", dict(collections.Counter(d['kind'] for d in ds).most_common(5)))
    print("        origin:", dict(collections.Counter(origin(p) for p in files).most_common(6)))
TAGS=collections.Counter()
for name, ds in G.items():
    for d in ds:
        for t in ('Soutlier','retyped','SEid','SMid','unbound'):
            if ' '+t in d['cls']: TAGS[(name[:3],t)]+=1
print('tags per group:', sorted(TAGS.items()))
json.dump({k:[tuple(d.get(x,'-') for x in ('path','line','kind','decl','key','gen','sub','elab','mono')) for d in v] for k,v in G.items()}, open(sys.argv[2],"w"))
