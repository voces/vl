# Has the program $1 open an address of a server that knows one cipher alone, by macOS's own `openssl`, which still has the weak
# ones. The directory has the certificates of fetch.sh.
port=$((20000 + $$ % 20000))
for cipher in AES128-GCM-SHA256 AES256-SHA256 ECDHE-RSA-CHACHA20-POLY1305 RC4-SHA DES-CBC3-SHA; do
  : > weak.log
  /usr/bin/openssl s_server -accept $port -key key.pem -cert good.pem -tls1_2 -cipher $cipher -www > weak.log 2>&1 &
  for _ in $(seq 100); do ! grep -q ACCEPT weak.log || break; sleep 0.05; done
  echo "$cipher: $(SSL_CERT_FILE=ca.pem timeout 20 "$1" https://localhost:$port/)"
  kill $!
  wait $! 2> /dev/null
  port=$((port + 1))
done
echo "no issuers: $(SSL_CERT_FILE=/nowhere timeout 20 "$1" https://localhost:$port/)"
