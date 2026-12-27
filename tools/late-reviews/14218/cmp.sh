# cmp.sh FILE A B C
f=$1; shift; r=(); for b in "$@"; do r+=("$(NO_COLOR=1 timeout 60 /tmp/b/$b run $f 2>&1 | grep -v '^$\|WARN\|^  ' | head -14 | tr '\n' ' ' | cut -c1-170)"); done
if [ "${r[0]}" == "${r[2]}" ] && ! grep -q ERROR <<<"${r[0]}"; then echo "ok $(basename $f .vl)$([ "${r[0]}" != "${r[1]}" ] && echo ' (new)')"; else echo "== $(basename $f .vl)"; echo "  N ${r[0]}"; echo "  B $([ "${r[0]}" == "${r[1]}" ] && echo same || echo "${r[1]}")"; echo "  T $([ "${r[0]}" == "${r[2]}" ] && echo same || echo "${r[2]}")"; fi
