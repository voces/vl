# prof.sh COMPILER NAME PLACE M N check|build [rows]: a fuel profile, functions of compiler/core and by share with what they call
D=$(mktemp -d); vl run $(dirname $0)/one.vl -- "$2" $3 $4 $5 $D
f=$(VL_CORE=new VL_NO_CACHE=1 VL_FUEL=1 VL_PROFILE_GUEST=$D/p.json VL_PROFILE_GUEST_FUEL=1 vl $6 $D/main.vl --compiler $1 $([ $6 = build ] && echo -o $D/o.wasm) 2>&1 | grep "^.fuel" )
echo "######## $2 $3 $4 $5 $6 $f"
vl run /home/user/vl/scripts/profile-rank.vl -- $D/p.json 400 --alloc 2>/dev/null | tail -n +3 | sort -k2,2 -gr | awk '$2<85' | head -${7:-22} | cut -c1-90
