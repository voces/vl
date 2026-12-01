// utf8-decode — see main.vl
const PASSES = 400;

function block(mixed) {
  const out = [];
  let v = 7;
  while (out.length < 100000) {
    v = (v * 31 + 17) % 999983;
    const r = mixed ? v % 4 : 0;
    if (r === 0) out.push(32 + v % 95);
    else if (r === 1) out.push(0xC3, 0x80 + v % 64);
    else if (r === 2) out.push(0xE4, 0x80 + v % 64, 0x80 + (v >> 6) % 64);
    else out.push(0xF0, 0x9F, 0x80 + v % 64, 0x80 + (v >> 6) % 64);
  }
  return Uint8Array.from(out);
}

function main() {
  const blocks = [block(false), block(true)];
  const dec = new TextDecoder("utf-8", { fatal: true });
  const enc = new TextEncoder();
  let total = 0;
  let acc = 0;
  for (let p = 0; p < PASSES; p++) {
    for (const b of blocks) {
      const s = dec.decode(b);
      const bytes = enc.encode(s);
      total += bytes.length;
      acc += bytes[p % bytes.length];
    }
  }
  console.log(total);
  console.log(acc);
}

main();
