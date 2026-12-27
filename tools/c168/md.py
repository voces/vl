from reach import *
import json
rows=[tuple(r) for r in json.load(open('rows.json'))]
S4={'cli_type':'vl type'}
def kind(f,t,a):
    if f=='cli_type': return 4,'A `vl type`'
    if a in('heapWindowRead',): return 4,'C heap window'
    if f=='trap_site' : return 4,'D where the compiler stopped'
    if a.startswith('emitFnSpan') or a in('monoOrigNodeOfSlot','fnDispNames'): return 4,'D which function an engine refused'
    if a.startswith(('symRef','symInlay')) or a in('symOccCount','symOccStartLine','symOccStartCol','symOccEndLine','symOccEndCol','symOccIsDeclAt','symOccBinding','symOccTokAt','symOccKindAt','symDefAt','esTextOfDecl'): return 4,'B editor: uses, hints, colors, effects'
    if t in('mem_layout','emit_abi_kind','emit_dts') and not a.startswith('abi') or a in('memGiven',) or a.startswith(('setHeap','setMemory','setShared','setLow','setImport','setEmit')): return 1,'to a file about the output'
    if t=='check_diag_text' or a in('isNumIntrinsicName','isBuiltinCallName','homeMaskOf','nearNameAmong','demangleMsg','isAmbientTyName','checkNotIntrinsicName','checkNotIntrinsicImportLocal','declNameRefusal','declParamsAfterSelf','declFirstParamIsSelf','fnDeclIx','constLetsAfterParse','elabSlotRefusedKey','symSetEnabled'): return 1,'names and texts'
    if a in('T','tErr','redunRows','warnRows','recordTestWarning') or a.startswith(('redun','rcoal','isval','expInf','plusLink','strIdx','discLeaf')): return 2,'the list of messages, and what the linter is told'
    if f=='std_exports': return 2,'types of the built-in methods of std'
    if f in('cli_build',) or a in('otherBoundary',): return 2,'declarations'
    if a.startswith('sym') or a=='SymText': return 2,'editor, answered by core_ask.vl'
    return 3,'goes'
if __name__=='__main__':
    n=collections.Counter();T=collections.defaultdict(lambda:collections.defaultdict(list))
    for f,t,a in rows:
        k,w=kind(f,t,a); n[k]+=1; T[(k,w)][f].append(a)
    print(n)
    for (k,w),d in sorted(T.items(),key=lambda x:(x[0][0]!=4,x[0])):
        print(f'\n**Kind {k}: {w}** ({sum(map(len,d.values()))})\n')
        for f,l in sorted(d.items()): print(f'- `{f}`: '+' '.join(sorted(set(l))))
