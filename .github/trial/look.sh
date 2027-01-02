#!/bin/bash
# $1 is the program `look`. Everything is in a new folder, and no folder is removed.
g=$1; d=$(mktemp -d); d=$(cd $d; pwd -P); cd $d; mkdir -p Home/me
for p in home/ME Home/../Home/me; do echo "$p: $($g same $d/Home/me $d/$p)"; done
echo "data volume: $($g same $d/Home/me /System/Volumes/Data$d/Home/me)"
cat > s.py <<'P'
import socket,time
l=socket.socket(socket.AF_UNIX); l.bind("busy"); l.listen(1); k=[]
for i in range(200):
    c=socket.socket(socket.AF_UNIX); c.setblocking(False)
    try: c.connect("busy")
    except OSError: break
    k.append(c)
b=socket.socket(socket.AF_UNIX); b.bind("bound")
u=socket.socket(socket.AF_UNIX,socket.SOCK_DGRAM); u.bind("letters")
x=socket.socket(socket.AF_UNIX); x.bind("dead"); x.close()
print("ready",flush=True); time.sleep(15)
P
python3 s.py > ready & s=$!; while ! [ -s ready ]; do sleep 0.1; done
echo "open a socket's file: $($g list busy)"
for p in busy bound letters s.py dead; do echo "listen $p: $($g listen $p)"; done
kill $s
$g run "i=0; while [ \$i -lt 300000 ]; do i=\$((i+1)); done"
