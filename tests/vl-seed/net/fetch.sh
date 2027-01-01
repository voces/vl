# Runs fetch.vl in the new directory $1, built with the `vl` $2 and the compiler $3: natively, and then under Node, with the
# server fetch.mjs and certificates of an issuer that is made here.
set -e
here=$PWD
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
  sign expired ca here -1
  sign foreign stranger here 9
  sign other ca other 9
  mkfifo in
  node "$here/tests/vl-seed/net/fetch.mjs" . < in &
  exec 9> in
  (cd "$here" && "$2" build tests/vl-seed/net/fetch.vl --target=linux-x64 -o "$1/fetch" --compiler "$3")
  for _ in $(seq 200); do [ -s ports ] || sleep 0.05; done
} > log 2>&1
read -r one two rest < ports
SSL_CERT_FILE=ca.pem timeout 60 ./fetch $one $two $rest | tee native
cd "$here"
"$2" run --engine=node tests/vl-seed/net/fetch.vl --compiler "$3" -- $one $two > "$1/node" 2>&1
echo "what differs under Node:"
sed -E "/^secure, the first/,\$d; s/: (22|28|29|73) .*/: \1/" "$1/native" | diff - "$1/node"
