import os,re
os.makedirs('p5',exist_ok=True)
for l in open('all'):
    f=l.strip(); s=open(f).read(); n=re.search(r'lib(\d+)',s).group(1)
    lib=open(f'p4/lib{n}.vl').read().replace('export const','const')
    # each call of a slot by the function itself: one list, one module
    open('p5/'+os.path.basename(f),'w').write(lib+s.split('\n',1)[1])
