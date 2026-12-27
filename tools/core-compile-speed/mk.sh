# mk.sh OUT : the tooling compiler of the tree, built by today's compiler
cd /tmp/p/shp; export PATH=$PWD/scripts/vl-host/target/release:$PATH; . scripts/self-compile-gc.sh; export VL_COMPILE_GC_BUDGET=3584M VL_NO_HOST_IMPORTS=1
vl build --names compiler/entry_tooling.vl -o $1 2>&1 | grep -v "^wrote" | head -${2:-30}
