import sys,re,glob,subprocess
sys.path.insert(0,'/tmp/w/c168')
from mv import *
C=R+'compiler/'
move(['TDiag'],'check_types','type_errors',head='''// The errors found in a program's types, whichever core checked it: the rows, and which tokens an
// error at a node covers. The driver reads them for `vl check`, `vl build` and the editor.''')
move(['jwGenTokStart','jwSetGenTokStart','jwTokIsGenerated'],'check_sym_occ','check_findings')
q=['redunCount','redunSLineAt','redunSColAt','redunELineAt','redunEColAt','redunMsgAt']+['rcoal'+x for x in('Count','LineAt','ColAt','EndAt','CodeAt','MsgAt')]+['isval'+x for x in('Count','LineAt','ColAt','EndAt','TokAt','MsgAt','CodeAt')]
move(q,'check_query','check_findings')
move(['expInf'+x+'At' for x in('Line','Col','End','Tok','Type','Msg')]+['expInfCount'],'check_query','check_pin_hints')
fs=[f for f in subprocess.check_output(['git','ls-files','*.vl','tests/vl-instruments','.ts'],text=True).split() if f.endswith('.vl') and not f.startswith('tests/cases')]
for f in fs+['compiler/type_errors.vl']:
    s=open(R+f).read()
    if 'T.diags' not in s: continue
    o=s; s=re.sub(r'(?<![\w.])T\.diags',"E.diags",s)
    if f.startswith('compiler/'):
        code=re.sub(r'(?m)//.*$','',s)
        if re.search(r'(?<![\w.])E\.diags',code): s=addimp(s,['E'],'type_errors')
        if not used(s,'T') and f!='compiler/check_types.vl':
            s=pat('check_types').sub(lambda m:fmt(m[1],[x for x in items(m[2]) if x[0]!='T'],(m[3] or './')+'check_types'),s)
    open(R+f,'w').write(s)
