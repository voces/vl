#!/bin/bash
# Tries `vl` itself on a Mac.
t() { perl -e 'alarm shift; exec @ARGV' "$@"; echo "code $?"; }
V=$PWD/vl-mac; export VL_STD=$PWD/std NO_COLOR=1; W=$(mktemp -d); R=$PWD
s() { echo "== $*"; }
s version; t 10 $V --version
s help; t 10 $V --help | head -5
s eval; t 20 $V run -e 'print(6 * 7)'
s eval2; time t 20 $V run -e 'print(6 * 7)'
echo "left: $(ls $TMPDIR | grep '^vl' | head)"
cat > $W/a.vl <<'P'
import { programArgs } from "std:args"
const all = programArgs()
if all is string[] { print(all.join("|")) }
print("text \{1.5 * 3.0}")
P
s run; t 20 $V run $W/a.vl -- one "two  3"
s check; t 20 $V check $W/a.vl
echo 'const x: i32 = "a"' > $W/b.vl
s check-bad; t 20 $V check $W/b.vl; t 20 $V run $W/b.vl
s build; t 20 $V build $W/a.vl --target=macos-arm64 -o $W/a; t 5 $W/a x y; t 20 $V build $W/a.vl -o $W/a.wasm; ls -la $W
s exit; t 20 $V run -e 'import { exit } from "std:process"
exit(7)'
s trap; t 20 $V run -e 'const a = [1, 2]
let i = 5
print(a[i])'
s profile; t 20 $V run --profile -e 'print(1)'
s link; ln -s $V $W/vl2; (cd $W; PATH=$W:$PATH t 20 vl2 run a.vl -- by link)
s test; cat > $W/c.test.vl <<'P'
import { it } from "std:test"
import { expect } from "std:test"
it("adds", () => { expect(1 + 1).toEqual(2) })
it("fails", () => { expect(1 + 1).toEqual(3) })
P
cp $W/c.test.vl $W/d.test.vl
t 60 $V test $W/c.test.vl; t 60 $V test $W
s check-many; time t 120 $V check $R/std 2>&1 | tail -3
s self; time t 300 $V check $R/compiler/cli.vl 2>&1 | tail -2
s interrupt; (perl -e '$SIG{INT}="DEFAULT"; alarm 20; exec @ARGV' $V run -e 'import { every } from "std:timer"
print("up")
every(1000, (t) => { print("tick") })' & p=$!; sleep 2; kill -INT $p; wait $p; echo "code $?")
s left; sleep 1; ps ax | grep -v grep | grep 'vl-mac\|read x\|/program'; ls $TMPDIR | grep '^vl'
exit 0
