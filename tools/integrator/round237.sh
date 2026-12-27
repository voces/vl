cd /tmp/wb
bash scripts/refresh-compiler.sh > /tmp/nn/r237.log 2>&1; echo "exit $?" >> /tmp/nn/r237.log
bash scripts/lint-self.sh > /tmp/nn/lint237.log 2>&1; echo "exit $?" >> /tmp/nn/lint237.log
(for t in linked linked_values; do bash scripts/vl-test.sh "$(which vl)" build/vl-compiler.wasm tests/vl/core/$t.test.vl > /tmp/nn/l237$t.log 2>&1; echo "exit $?" >> /tmp/nn/l237$t.log; done) &
VL_COMPILE_GC_BUDGET=3584M vl build compiler/entry_tooling.vl --compiler build/vl-compiler.wasm -o /tmp/nn/t237.wasm > /tmp/nn/b237.log 2>&1; echo "exit $?" >> /tmp/nn/b237.log
vl run scripts/both-cores.vl -- --check --new /tmp/nn/t237.wasm > /tmp/nn/c237.log 2>&1; echo "exit $?" >> /tmp/nn/c237.log
wait
