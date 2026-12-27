# lw.sh DIR: the program of two modules on the new core beside the one of one module on the interpreter (VLC names the compiler)
[ -f "$VLC" ] || { echo "no compiler: set VLC"; exit 1; }
a=$(timeout 20 node --experimental-strip-types /home/user/vl/scripts/oracle/oracle.ts run $1/one.vl 2>/dev/null); c=$?
b=$(VL_CORE=new timeout 20 vl run $1/main.vl --compiler $VLC 2>&1)
if [ $c = 5 ]; then echo "outside	$1"; elif [ "$a" = "$b" ]; then echo "same	$1"; elif echo "$b" | grep -q "^.ERROR"; then echo "refused	$1	$(echo "$b" | grep -m1 ERROR | cut -c1-150)"; else echo "DIFF	$1"; fi
