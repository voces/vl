import re,os,subprocess
fs=[f for f in subprocess.check_output(['git','ls-files','*.vl'],text=True).split() if not f.startswith('tests/cases')]
exp={}
for f in fs:
    if f.startswith('compiler/'):
        s=open(f).read(); e=set(re.findall(r'(?m)^export (?:let|const|function|type|extern function) (\w+)',s))
        for b in re.findall(r'(?ms)^export \{([^}]*)\}',s): e|={x.split(' as ')[-1].strip() for x in re.sub(r'//.*','',b).split(',')}
        exp[os.path.abspath(f)[:-3]]=e
for f in fs:
    s=open(f).read()
    for b,p in re.findall(r'(?ms)^import \{([^}]*)\} from "(\.[^"]*)"',s):
        q=os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(f)),p))
        if q in exp:
            for x in re.sub(r'//.*','',b).split(','):
                n=x.split(' as ')[0].strip()
                if n and n not in exp[q]: print(f,p,n)
