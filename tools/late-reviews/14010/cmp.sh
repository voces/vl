f=$1; t=$2; z(){ timeout 30 /tmp/b/$1 run $f 2>&1 | grep -v "0x\|^$" | head -8; }
a=$(z $t); b=$(z $t.old); [ "$a" = "$b" ] && { echo same; exit; }
p=$(tail -n +31 $f | tr '\n' ';'); A=$(echo "$a" | grep -m1 "rror" || echo "$a" | head -3); B=$(echo "$b" | grep -m1 "rror" || echo "$b" | head -3)
case "$a" in *"not built"*) echo "NB $p | $(echo $B | cut -c1-70)";; *"[ERROR]"*) case "$b" in *"[ERROR]"*) echo words;; *) echo "REFUSED $p | $(echo $A | cut -c1-90) | $(echo $B)";; esac;; *) echo "OTHER $p | $(echo $A | cut -c1-90) | $(echo $B | cut -c1-120)";; esac
