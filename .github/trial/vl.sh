#!/bin/bash
# Asks real servers.
cat > ask.vl <<'V'
import { IoError, fetch } from "std:http"
for url in ["https://github.com/", "https://www.apple.com/", "https://expired.badssl.com/", "https://self-signed.badssl.com/", "https://wrong.host.badssl.com/", "https://tls-v1-1.badssl.com:1011/"] {
  fetch(url).onDone((r) => { print(if r is IoError { "\{url} \{r.msg}" } else { "\{url} \{r.status} \{r.body.length > 0}" }) })
}
V
VL_STD=$PWD/std ./vl-mac build ask.vl --target=macos-arm64 -o ask && time ./ask
otool -l ask | grep -A3 LOAD_DYLIB | head
