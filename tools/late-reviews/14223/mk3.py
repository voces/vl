n=200
G=['function f(x) { return x.length }','function f(x) { return x.trim() }','function f(x) { return x[0] }','function f(x) { return "\\{x.a}" }']
U=['const l = [f]\nconst g = l[0]\nprint(l.length)\nprint(g == l[0])','const r = { f }\nfunction id(r) { return r }\nconst q = id(r)\nprint(1)','let k = f\nk = f\nprint(1)','const l = []\nl.push(f)\nprint(l.length)','const m = Map()\nm["a"] = f\nprint(m.length)','function mk() { return f }\nconst z = mk()\nprint(1)','function mk() { return { f } }\nconst z = mk()\nprint(1)','const l = [f, f]\nfor h in l { print(1) }','function f2(y) { return f }\nprint(1)\nconst g = f2(1)','const l: (typeof f)[] = [f]\nprint(l.length)','export const l = [f]','const l = [f]\nlet i = 0\nconst h = if i > 0 { l[0] } else { null }\nprint(h == null)','const a = [[f]]\nprint(a[0].length)\nconst b = a[0]\nb.push(f)']
for g in G:
  for u in U: n+=1; open(f'{n}.vl','w').write(g+'\n'+u+'\n')
print(n)
