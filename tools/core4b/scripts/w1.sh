# w1.sh NAME: build and wait
cd /tmp; (nohup bash /tmp/c2/bg6c.sh $1 >/dev/null 2>&1 &)
for i in $(seq 1 116); do sleep 5; [ -f /tmp/c2/$1.log ] && grep -q "202[0-9]" /tmp/c2/$1.log && break; done; head -30 /tmp/c2/$1.log
