# Runs fetch.vl in the new directory $1, built with the `vl` $2 and the compiler $3, or its own where that is empty: natively, and then under Node, with the
# server fetch.mjs and certificates of an issuer that is made here.
set -e
here=$PWD
if [ "$(uname -m)" = aarch64 ]; then target=linux-arm64; else target=linux-x64; fi
mkdir -p "$1"
cd "$1"
{
  printf 'basicConstraints=critical,CA:TRUE\n' > ca.ext
  for ca in ca stranger; do
    openssl req -newkey rsa:2048 -nodes -keyout "$ca.key" -out "$ca.csr" -subj "/CN=$ca"
    openssl x509 -req -in "$ca.csr" -signkey "$ca.key" -extfile ca.ext -days 9 -out "$ca.pem"
  done
  openssl req -newkey rsa:2048 -nodes -keyout key.pem -out key.csr -subj "/CN=test"
  printf 'subjectAltName=DNS:localhost,IP:127.0.0.1\n' > here.ext
  printf 'subjectAltName=DNS:other.example\n' > other.ext
  sign() { openssl x509 -req -in key.csr -CA "$2.pem" -CAkey "$2.key" -set_serial 1 -extfile "$3.ext" -days "$4" -out "$1.pem"; }
  sign good ca here 9
  # Which of the two ways to make an expired one there is depends on the version.
  sign expired ca here -1 || openssl x509 -req -in key.csr -CA ca.pem -CAkey ca.key -set_serial 1 -extfile here.ext \
    -not_before 20200101000000Z -not_after 20200102000000Z -out expired.pem
  sign foreign stranger here 9
  sign other ca other 9
  # The right name stands only where its holder's does.
  openssl req -new -key key.pem -out holder.csr -subj "/CN=localhost"
  printf 'basicConstraints=CA:FALSE\n' > none.ext
  openssl x509 -req -in holder.csr -CA ca.pem -CAkey ca.key -set_serial 1 -extfile none.ext -days 9 -out holder.pem
  mkfifo in
  node "$here/tests/vl-seed/net/fetch.mjs" . < in &
  exec 9> in
  (cd "$here" && "$2" build tests/vl-seed/net/fetch.vl --target=$target -o "$1/fetch" ${3:+--compiler "$3"})
  for _ in $(seq 200); do [ -s ports ] || sleep 0.05; done
} > log 2>&1
read -r one two rest < ports
# As from a program that ignores the end of others, of which the system keeps no exit codes then.
SSL_CERT_FILE=ca.pem timeout 60 bash -c 'trap "" CHLD; exec ./fetch "$@"' - $one $two $rest | tee native
cd "$here"
echo "WebSockets with TLS:"
"$2" build tests/vl-seed/net/wss.vl --target=$target -o "$1/wss" ${3:+--compiler "$3"} > "$1/log2" 2>&1
(cd "$1" && SSL_CERT_FILE=ca.pem timeout 60 ./wss $one $two $rest)
"$2" run --engine=node tests/vl-seed/net/fetch.vl ${3:+--compiler "$3"} -- $one $two > "$1/node" 2>&1
echo "what differs under Node:"
sed -E "/^secure, the first/,\$d; s/: (22|28|29|73) .*/: \1/" "$1/native" | diff - "$1/node"
echo "where the loader only reports:"
timeout 60 env LD_TRACE_LOADED_OBJECTS=1 "$1/fetch" $one $two $rest | grep "^secure, the first" | sed 's#`[^`]*/ld-linux[^`]*`#the loader#'
