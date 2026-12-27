n=0
def p(s):
  global n; n+=1; open(f'{n}.vl','w').write(s+'\n')
V='function v() { print("v") }\n'
for s in ['v()','(v())','g(() => v())','g(() => 3)','g(v)','r.f()','xs.push(1)','if t { v() } else { v() }','{ v() }','o?.f()','die()','h[0]()']:
  for a in ['_ => print("d")','_ => 1','1 => print("a"), _ => print("b")','i32 => print("i"), _ => print("o")','null => print("n"), _ => print("o")']:
    pre=V+'function g<T>(f: () => T): T { return f() }\nconst r = { f: v }\nconst xs = [2]\nconst t = 1 > 0\nconst o: { f: () => void } | null = r\nfunction die(): never { return unreachable() }\nconst h = [v]\n'
    if 'die' not in s: pre=pre.replace('function die(): never { return unreachable() }\n','')
    p(pre+f'match {s} {{ {a} }}')
    p(pre+f'function q(k) {{\n  match k() {{ {a} }}\n}}\nq(() => {s})')
F=['1e39','-1e39','3.5e38','3.4e38','1.5','16777217','1','0.1','1e-50','340282356779733661637539395458142568448']
for f in F:
  p(f'const x = {f}\nfunction s(y: f32) {{ print(y) }}\ns(x)')
  p(f'const x = [{f}, 1.5]\nfunction s(y: f32[]) {{ print(y.length) }}\ns(x)')
L=[('i32[][]','readonly (string | i32)[][]'),('i32[][]','(string | i32)[][]'),('i32[][][]','(string | i32)[][][]'),('string[][]','(string | null)[][]'),('Map<string, i32[]>','Map<string, (i32 | null)[]>'),('i32[][]','(f64 | string)[][]'),('i32[][]','f64[][]'),('i32[][]','i64[][]'),('"a"[][]','string[][]'),('{ a: i32[] }[]','{ a: (i32 | string)[] }[]'),('i32[][]','(i32[] | string)[]'),('i32[][]','(i32[] | null)[]'),('Set<i32>[]','Set<i32 | string>[]'),('i32[][] | null','(i32 | string)[][] | null'),('boolean[][]','(boolean | i32)[][]'),('1[][]','i32[][]')]
for a,b in L:
  p(f'function s(y: {b}) {{ print("s") }}\nfunction t(x: {a}) {{ s(x) }}')
  p(f'function t(x: {a}) {{\n  const y: {b} = x\n  print("t")\n}}')
  p(f'function t(x: {a}) {{\n  const y: {{ q: {b} }} = {{ q: x }}\n  print("t")\n}}')
  p(f'function t(x: {a}): {b} {{ return x }}')
print(n)
