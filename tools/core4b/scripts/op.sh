cd $(cat /tmp/c2/opdir); one(){ echo "== $2: $(VL_CORE=new timeout 60 vl run $2/main.vl --compiler /tmp/c2/vlc.$1.wasm 2>&1 | head -${3:-14} | cut -c1-230 | tr '\n' '|')"; }; export -f one
[ -f /tmp/c2/vlc.$1.wasm ] || { echo no build; exit 1; }
ls | xargs -P4 -I{} bash -c "one $1 {}" | sort
