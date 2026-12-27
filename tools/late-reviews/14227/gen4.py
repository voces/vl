# gen4.py: the export's own function has each of the 47 forms; nobody, or another module, puts one in
import gen,os
os.makedirs('p4',exist_ok=True); n=0
C=['print(pages[0](7))','print(pages[0]("t"))','print(pages[0](null) == null)\nprint(pages[0](3))','print(pages[0]([1]).length)\nprint(pages[0]({ a: 2 }).a)','function ap(f: (i32) => i32) { return f(4) }\nprint(ap(pages[0]))','const fs: ((string) => string)[] = [pages[0]]\nprint(fs[0]("z"))','print([1, 2].map(pages[0]).length)']
AX=gen.AUX.split('\n')
for i,f in enumerate(gen.F):
  a='const t = 1 > 0\n'
  for nm,d in gen.D.items():
    if nm in f: a+=d
  for nm,b in {'same(':0,'pages0(':1,'mayb(':2,'try1(':3,'put(':4}.items():
    if nm in f: a+=AX[b]+'\n'
  open(f'p4/lib{i}.vl','w').write(a+f'export const pages = [{f}]\n')
  for j,c in enumerate(C):
    for k in (0,1):
      open(f'p4/{i}_{j}_{k}.vl','w').write(f'import {{ pages }} from "./lib{i}"\n'+('pages.push((q) => q)\nprint(pages[1](6))\n' if k else '')+c+'\n'); n+=1
print(n)
