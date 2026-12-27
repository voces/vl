# lists names that a changed core file calls or uses and doesn't import (vl check hangs on those)
import re,sys,glob,subprocess
ex={}
for p in glob.glob('/tmp/n6/compiler/core/*.vl')+['/tmp/n6/compiler/ir.vl','/tmp/n6/compiler/ast.vl']:
    for n in re.findall(r'^export (?:function|const|type|let) (\w+)',open(p).read(),re.M): ex.setdefault(n,p)
for p in subprocess.run('git diff --name-only HEAD origin/claude/batch-1226c -- compiler/core; git diff --name-only -- compiler/core; git ls-files -o compiler/core',shell=True,capture_output=True,text=True,cwd='/tmp/n6').stdout.split():
    try: t=open('/tmp/n6/'+p).read()
    except: continue
    b=re.sub(r'//.*','',t); b=re.sub(r'"(\\.|[^"\\])*"','""',b)
    imp={x.strip().split(' as ')[-1] for m in re.finditer(r'import \{([^}]*)\}',b) for x in m[1].split(',')}
    b2=re.sub(r'import \{[^}]*\} from ""','',b)
    de=set(re.findall(r'(?:function|const|let|type) (\w+)',b2))|set(re.findall(r'[(,]\s*(\w+)\s*[:,)]',b2))
    use=set(re.findall(r'(?<![.\w])([A-Za-z_]\w*)(?=\()',b2))|set(re.findall(r'(?<![.\w])([A-Z]\w+)\b',b2))
    miss=[n for n in use-imp-de if n in ex]
    if miss: print(p,miss)
