# c3.sh FILE NEW BASE TODAY: accept/refuse/run and first message
f=$1; shift; l=$(basename $f .vl); for b in $*; do a=$(NO_COLOR=1 timeout 60 /tmp/b/$b run $f 2>&1); if grep -q '\[ERROR\]' <<<"$a"; then l="$l	REF $(grep -m1 '\[ERROR\]' <<<"$a" | cut -c10-120)"; else l="$l	RUN $(tr '\n' ' ' <<<"$a" | cut -c1-60)"; fi; done; echo "$l"
