import sys,re,subprocess
# splits a program in its 4 functions and prints the function(s) whose lines differ
d,g,vl=sys.argv[1:4]
out=subprocess.run([vl,'run',f'{d}/{g}.vl'],capture_output=True,text=True).stdout.split('\n'); want=open(f'{d}/{g}.out').read().split('\n')
bad=[i for i,(a,b) in enumerate(zip(out,want)) if a!=b]
src=open(f'{d}/{g}.vl').read(); fs=re.findall(r'(function f(\d+).*?\n}\n)',src,re.S); rest=src[src.rindex('\n}\n')+3:]
n=0
for f,i in fs:
    c=f.count('print(')+(1 if 'return' in f else 0)
    if any(n<=b<n+c for b in bad):
        print(f+'\n'.join(l for l in rest.split('\n') if re.search(rf'\b[fgarz]{i}\b|\ba{i}_',l)),'\n  got',out[n:n+c],'want',want[n:n+c])
    n+=c
