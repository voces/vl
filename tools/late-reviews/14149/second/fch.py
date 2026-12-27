import random
R=random.Random(5)
PL={"1 | 2 | f32":"xw","1 | f64":"xdw","1 | 30 | f64 | string":"xdws","f32":"xw","f64":"xdw","i32 | f32":"xwi","1 | 2 | f64 | null":"xdwn","1 | 2 | i64 | f32":"xwg","30 | f32 | string":"xws","f32 | null":"xwn","i32 | f64 | string":"idws","":"xdiwg", "1 | 2 | i32":"iw","30 | i64":"gw"}
for n in range(260):
    L=["function k(n: i32): i32 { return n }","const x: f32 = 1.5","const d: f64 = 3.5","const i: i32 = 11","const g: i64 = 9"]
    P=R.choice(list(PL)); ks=PL[P]
    def leaf():
        c=R.choice(ks+"ww")
        return {"x":"x","d":"d","i":"i","g":"g","n":"null","s":'"t"'}.get(c) or R.choice(["1","2","2.5","0.5","30","1"])
    def ex(d):
        if d==0 or R.random()<.15: return leaf()
        r=R.random(); pre=R.choice(["","","","k(1)\n  "])
        a,b,c=ex(d-1),ex(d-1),ex(d-1); m=R.randint(1,3)
        if r<.45: return f"if k(c) == {m} {{ {pre}{a} }} else {{ {b} }}"
        if r<.75: return f"if k(c) == {m} {{ {pre}{a} }} else if c == {m%3+1} {{ {b} }} else {{ {c} }}"
        return f"match k(c) {{ 1 => {a}, 2 => {b}, _ => {c} }}"
    e=ex(R.randint(1,3)); form=R.randrange(5)
    A=f": {P}" if P else ""
    if form==0 or not P: L.append(f"function f(c: i32){A} {{ return {e} }}")
    elif form==1: L.append(f"function f(c: i32){A} {{ const v{A} = {e}\n  return v }}")
    elif form==2: L.append(f"function f(c: i32){A} {{ const r: {{ v{A} }} = {{ v: {e} }}\n  return r.v }}")
    elif form==3: L.append(f"function id(v{A}){A} {{ return v }}\nfunction f(c: i32){A} {{ return id({e}) }}")
    else: L.append(f"function f(c: i32){A} {{ const l: ({P})[] = []\n  l.push({e})\n  return l[0] }}")
    L.append("for c in 1 to 3 {\n  const v = f(c)\n  print(\"\\{v}\")" if "null" not in P else "for c in 1 to 3 {\n  const v = f(c)\n  print(if v == null { \"-\" } else { \"\\{v}\" })")
    ms=[t for t in P.split(" | ") if t in("i32","i64","f32","f64","string","null")]
    if len(P.split(" | "))>1:
        for t in ms: L.append(f"  print(v is {t})")
    L.append("}")
    open(f"c/{n}.vl","w").write("\n".join(L)+"\n")
