import glob, collections
c = collections.Counter(); bad = []
for f in sorted(glob.glob("g*f.vl")):
    a = open(f + ".h", errors="replace").read(); s = open(f[:-4] + "s.vl.h", errors="replace").read()
    if "rc 0" in a.splitlines()[-1:]:
        if a == s: c["runs, same as the safe form"] += 1
        else: c["WRONG"] += 1; bad.append(f)
    elif "ERROR" in a:
        k = "refused"
        if "ERROR" in s: k = "safe form refused too"; bad.append(f) if len(bad) < 3 else None
        elif "may be `null`" not in a and "not built yet" not in a: k = "refused, other words"; bad.append(f)
        c[k] += 1
    else: c["other: " + a.splitlines()[-1]] += 1; bad.append(f)
print(dict(c)); print(bad[:12])
