S={'i32[][]':'[[1, 2], [3]]','string[][]':'[["a"], ["b", "c"]]','f64[][]':'[[1.5], [2]]','{ a: i32[] }[]':'[{ a: [1, 2] }]','Map<string, i32[]>':None,'Set<1 | 2>[]':None,'(i32[] | string)[]':'[[1, 2], "q"]','i32[][] | string':'[[1, 2], [3]]'}
T=['readonly (readonly i32[])[]','readonly (readonly (i32 | string)[])[]','readonly (readonly f64[] | i32[] | string)[]','readonly (i32[] | string)[]','readonly (readonly i32[] | null)[]','readonly (i32[] | null)[]','readonly (readonly f64[] | string)[]','readonly (readonly f64[])[]','readonly (readonly (string | i32)[] | string[])[]','readonly (string[] | null)[]','readonly (readonly (f64 | string)[] | null)[]','readonly { a: readonly i32[] }[]','readonly { a: readonly f64[] }[]','readonly { a: i32[] | string }[]','readonly (readonly i32[] | i32[] | string)[]']
n=0
for s,v in S.items():
  if v is None: continue
  for t in T:
    n+=1; r='s'
    rd='if x is i32[] { "i\\{x.length}" } else if x is string { x } else if x == null { "n" } else { "o" }' if '|' in t else '"\\{x.length}"' if '{' not in t else '"r"'
    if 'readonly { a' in t: body='for x in v { print("r") }\nprint(v.length)'
    else: body='print(v.length)\nfor x in v {\nif x == null { print("n") } else if x is string { print(x) } else { print(x.length)\nfor y in x { print("\\{y}") } }\n}'
    if 'string' not in t: body=body.replace('} else if x is string { print(x) }','}')
    if 'null' not in t: body=body.replace('if x == null { print("n") } else ','')
    if 'string' not in t and 'null' not in t: body=body.replace('{ print(x.length)\nfor y in x { print("\\{y}") } }','print(x.length)\nfor y in x { print("\\{y}") }')
    for k,call in (('v',f'const s: {s} = {v}\ngo(s)'),('p',f'function via(s: {s}) {{ go(s) }}\nvia({v})'),('r',f'const s: {s} = {v}\nconst h: {{ q: {t} }} = {{ q: s }}\ngo(h.q)')):
      open(f'{n}{k}.vl','w').write(f'function go(v: {t}) {{\n{body}\n}}\n{call}\n')
K={'1 | 2':['1','2'],'1 | 2 | 5':['5'],'1 | 1.5':['1','1.5'],'1.5 | 2.5':['1.5'],'1 | "a"':['1','"a"'],'5000000000 | 1':['1','5000000000'],'"a" | "b"':['"a"'],'null | 1':['1','null'],'true | false':['true']}
P=['i32','i64','f64','f32','i32 | i64','f64 | i64','i32 | string','string','1 | 2','1 | 3','i32 | null','boolean']
for s,vs in K.items():
  for p in P:
    n+=1
    keys={'string':['"a"','"z"'],'boolean':['true','false']}.get(p) or (['1','2'] if p=='1 | 2' else ['1','3'] if p=='1 | 3' else ['1','2','7']+(['1.5'] if 'f' in p else [])+(['5000000000'] if '64' in p else [])+(['"a"'] if 'string' in p else [])+(['null'] if 'null' in p else []))
    open(f'{n}s.vl','w').write(f'const s: Set<{s}> = Set()\n'+''.join(f's.add({v})\n' for v in vs)+f'function look(v: Set<{s}>, k: {p}) {{ print(v.has(k)) }}\n'+''.join(f'look(s, {k})\n' for k in keys))
    open(f'{n}m.vl','w').write(f'const s: Set<{s}> = Set()\n'+''.join(f's.add({v})\n' for v in vs)+f'function look(v: readonly Set<{p}>, k: {p}) {{ print(v.has(k)) }}\n'+''.join(f'look(s, {k})\n' for k in keys))
