#!/bin/bash
# Runs each program of folder $1 and writes what it gave to folder $2; the same script runs on both systems.
t0=$(cd $(dirname $0); pwd); b=$(cd $1; pwd); rm -rf $2; mkdir -p $2; o=$(cd $2; pwd); w=$(mktemp -d); cd $w
t() { perl -e 'alarm shift; exec @ARGV' "$@"; }
PROBE="a ü=b" t 30 $b/probe one "two  3" "" <<< "in put" > $o/probe 2>&1; echo "code $?" >> $o/probe
t 60 $b/h > $o/h 2>&1; echo "code $?" >> $o/h
for n in beside detached stubborn held; do mkdir $n; (cd $n; t 60 $b/$n; echo "code $?") > $o/$n 2>&1; done
(cd detached; t 60 $b/detached again; echo "code $?") > $o/detached2 2>&1
for how in "" none idle last twice again busy stuck crash; do (cd $w; t 20 $b/stopped $how 2>/dev/null; echo "code $?") > $o/stopped-$how 2>&1; done
for how in none exit TERM KILL; do
  mkdir tied-$how; (cd tied-$how; t 60 $b/tied $([ $how = none ] || echo $how); echo "code $?"
  sleep 1; if kill -0 $(cat id) 2>/dev/null; then echo "still runs"; else echo gone; fi) > $o/tied-$how 2>&1
done
(t 20 $b/ticks; $b/ticks) > $o/ticks 2>&1; for k in 1 2 3; do (t 60 $b/times) >> $o/times-alone; done; node -e "let n=0,b=performance.now();const t=setInterval(()=>{if(++n==30){clearInterval(t);console.log(\"node\",performance.now()-b)}},10)" >> $o/ticks 2>&1
mkdir r; (cd r; t 60 $b/reader > $o/reader 2>&1)
for n in order late background times stops slow unread mesh http hostile addr unix dial websocket; do
  mkdir net-$n; (cd net-$n; t 90 $b/$n; echo "code $?") > $o/net-$n 2>&1 &
  [ $n = mesh ] && wait
done; wait
mkdir x; cd x
(ulimit -n 30; exec perl -e 'alarm 20; exec @ARGV' $b/crowded > port) & sleep 0.5; $b/crowded $(cat port) > $o/net-crowded 2>&1; kill $!
(t 20 $b/parted other &); sleep 0.5; t 5 $b/parted > $o/net-parted 2>&1; echo "code $?" >> $o/net-parted
bash $t0/look.sh $b/look > $o/look 2>&1
exit 0
