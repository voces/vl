# run.sh <folder of programs> <expected>: each program's output and code against that of Linux
D=$1; W=$2; n=0; bad=0; H=0
for f in $D/r*; do b=$(basename $f); perl -e 'alarm 40; exec @ARGV' $f > o 2> e; c=$?; n=$((n+1)); H=$((H+$(tr -cd H < e | wc -c))); { cat o; echo "code $c"; sed '/std:/d' e; } | tr -d H > o2
  tr -d H < $W/$b | cmp -s o2 - || { bad=$((bad+1)); [ $bad -lt 5 ] && { echo "== $b differs"; tr -d H < $W/$b | diff o2 - | head -8; }; }; done; echo "random: $n programs, $bad differ, workers brought $H"
