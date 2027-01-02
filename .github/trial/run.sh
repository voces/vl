# run.sh <folder of programs> <expected>: each program's output and code against that of Linux on one thread
D=$1; W=$2; n=0; bad=0
for f in $D/r*; do b=$(basename $f); perl -e 'alarm 20; exec @ARGV' $f > o 2> e; c=$?; n=$((n+1)); echo "code $c" >> o; sed '/std:/d' e >> o
  cmp -s o $W/$b || { bad=$((bad+1)); [ $bad -lt 5 ] && { echo "== $b differs"; diff o $W/$b | head -8; }; }; done; echo "random: $n programs, $bad differ"
