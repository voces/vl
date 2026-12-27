# one constant-carrying choice at i32 | f64, per place and form; prints what the first arm (300) is
F={'match4':'match K { 0 => 300, 1 => i, 2 => 2.5, _ => 1e3 }','match3':'match K { 0 => 300, 1 => i, _ => 2.5 }','match2':'match K { 0 => 300, _ => 2.5 }','nest':'match K { 0 => 300, _ => if K == 1 { i } else { 2.5 } }','block':'match K { 0 => { 300 }, 1 => i, _ => { 2.5 } }','call':'match K { 0 => 300, 1 => i, _ => h() }','callonly':'match K { 0 => 300, _ => h() }','elif':'if K == 0 { 300 } else if K == 1 { i } else { 2.5 }','ifd':'if K == 0 { 300 } else { h() }'}
T='i32 | f64'
P={'const':'const x: %s = {}\n  show(x)'%T,'assign':'let x: %s = i\n  x = {}\n  show(x)'%T,'arg':'show({})','argT':'at({})','ret':'show(r{n}(K))','list':'const x: (%s)[] = [{}]\n  show(x[0])'%T,'rec':'const x: {{ a: %s }} = {{ a: {} }}\n  show(x.a)'%T,'field':'const x: {{ a: %s }} = {{ a: i }}\n  x.a = {}\n  show(x.a)'%T,'push':'const x: (%s)[] = []\n  x.push({})\n  show(x[0])'%T,'map':'const x: Map<i32, %s> = Map()\n  x[0] = {}\n  show(x[0] ?? i)'%T,'null':'const x: %s | null = {}\n  if x != null {{ show(x) }}'%T,'none':'const x = {}\n  show(x)'}
import os
D='/dev/shm/dest'; os.makedirs(D,exist_ok=True)
for p,t in P.items():
  for f,e in F.items():
    h='const i: i32 = 7\nfunction h(): f64 { return 3.5 }\nfunction show(v) { print(if v is i32 { "i32" } else { "f64" }) }\nfunction at(v: i32 | f64) { show(v) }\n'
    if p=='ret': h+=f'function r(K: i32): {T} {{ return {e} }}\n'; b='show(r(K))'
    else: b=t.format(e)
    open(f'{D}/{p}-{f}.vl','w').write(h+'for K in 0 until 1 {\n  '+b+'\n}\n')
