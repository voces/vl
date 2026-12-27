# half.sh NAME REV: put REV in /home/user/vl, refresh its compiler, then both halves of the core's tests at once
cd /home/user/vl; . /tmp/env.sh; N=$1; git checkout -q --detach $2 || exit 1; rm -f /tmp/c2/$N.{la,lb}
bash scripts/fetch-host.sh > /tmp/c2/$N.host 2>&1; bash scripts/refresh-compiler.sh --quick > /tmp/c2/$N.ref 2>&1
t() { bash scripts/vl-test.sh scripts/vl-host/target/release/vl build/vl-compiler.wasm $1 > /tmp/c2/$2 2>&1; echo "done $? $(date +%T)" >> /tmp/c2/$2; }
t tests/vl/core/linked.test.vl $N.la & t tests/vl/core/linked_values.test.vl $N.lb & wait
bash scripts/lint-self.sh > /tmp/c2/$N.li 2>&1; echo "done $? $(date +%T)" >> /tmp/c2/$N.li
