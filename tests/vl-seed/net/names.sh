# Runs names.vl in the new directory $1, built with the `vl` $2 and the compiler $3, with files there in place of the
# system's and the port that the name servers of dns.mjs have.
set -e
mkdir -p "$1"
mkfifo "$1/in"
node tests/vl-seed/net/dns.mjs < "$1/in" > "$1/port" &
exec 9> "$1/in"
for _ in $(seq 200); do [ -s "$1/port" ] || sleep 0.05; done
printf '127.0.0.1\tlocalhost\n# 127.0.0.3 near\n::1 nope\n127.0.0.1  far\tnear # nearer caf\xe9\r\n' > "$1/hosts"
printf 'nameserver 127.0.0.1\n;x\nnameserver 127.0.0.2\nsearch corp.test.\noptions timeout:1 attempts:1\n' > "$1/resolv.conf"
cp -r std "$1/std"
sed -i "s#\"/etc/#\"$1/#; s/const DNS = 53/const DNS = $(cat "$1/port")/" "$1/std/net.vl"
VL_STD="$1/std" "$2" build tests/vl-seed/net/names.vl --target=linux-x64 -o "$1/names" --compiler "$3" > "$1/log" 2>&1
timeout 60 "$1/names"
