from g import *
STAY=set('''check_intrinsics check_suggest const_exact emit_bignum gen_state gen_open gen_slots gen_ops gen_helpers gen_types ir_rep_store missing_import rep_node rep_table tyname value_kinds type_cycle emit_lazy_plans map_respell map_shapes lower_syntax ir_lift unfold'''.split())
goes=old-STAY
if __name__=='__main__':
    tot=0
    for f in sorted(kept|core):
        by=collections.defaultdict(list)
        for a,l,t,k in IMP[f]:
            if t in goes: by[t].append(a+('(re-export)' if k=='export' else ''))
        if by:
            n=sum(map(len,by.values()));tot+=n
            print(f'## {f} {n}')
            for t in sorted(by): print('   ',t,':',' '.join(by[t]))
    print(tot)
    print('stay files import from goes:')
    for f in sorted(STAY):
        n=[(t,a) for a,_,t,_ in IMP[f] if t in goes]
        if n: print(f,len(n),n[:12])
