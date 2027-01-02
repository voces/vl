// Writes keys and signatures of Node's for `signature.vl`, as lines: `node made.mjs > made.txt`.
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign } from "node:crypto";

const line = (...words) => console.log(words.join(" "));
const hex = (b) => b.length === 0 ? "-" : Buffer.from(b).toString("hex");
const der = (k) => k.publicKey.export({ type: "spki", format: "der" });
const jwk = (k) => k.publicKey.export({ format: "jwk" });
const ec = (namedCurve) => generateKeyPairSync("ec", { namedCurve });
const rsa = (modulusLength, publicExponent = 65537) => generateKeyPairSync("rsa", { modulusLength, publicExponent });
const raw = (key) => ({ key, dsaEncoding: "ieee-p1363" });

// Each key by each way to read it, and what it signed.
const keys = [ec("P-256"), rsa(2048), rsa(3072, 3)];
for (const k of keys) {
  const j = jwk(k);
  line("key", hex(der(k)));
  line("same", j.kty, j.x ?? j.n, j.y ?? j.e);
  for (const m of [Buffer.alloc(0), Buffer.from("a"), randomBytes(10_000)]) {
    const s = sign("sha256", m, k.privateKey);
    line("valid", hex(m), hex(s), "as it is");
    line("invalid", hex(Buffer.concat([m, Buffer.from("b")])), hex(s), "a longer message");
    line("invalid", hex(m), hex(Buffer.concat([s, Buffer.alloc(1)])), "a longer signature");
    line("invalid", hex(m), hex(s.subarray(0, -1)), "a shorter signature");
    line("invalid", hex(m), "-", "no signature");
    line("invalid", hex(s), hex(m), "in the wrong order");
    line("invalid", hex(m), hex(Buffer.alloc(64)), "64 zeros");
    line("invalid", hex(m), hex(Buffer.alloc(64, 255)), "64 times 255");
    line("invalid", hex(m), hex(sign("sha384", m, k.privateKey)), "another hash");
    for (const other of keys) {
      if (other !== k) line("invalid", hex(m), hex(sign("sha256", m, other.privateKey)), "another key");
    }
  }
}
const [p, r] = keys;
// Enough of them that a number begins with a zero byte, and with a bit that is set.
line("key", hex(der(p)));
for (let i = 0; i < 1000; i++) {
  const m = Buffer.from(`${i}`);
  const s = sign("sha256", m, raw(p.privateKey));
  line("valid", hex(m), hex(s), "64 bytes");
  s[i % 64] ^= 1 << i % 8;
  line("invalid", hex(m), hex(s), "64 bytes with a changed bit");
}
// With `e` = 1, a signature is the padding alone.
const digest = createHash("sha256").update("a").digest();
const name = Buffer.from("3031300d060960864801650304020105000420", "hex");
const padded = [Buffer.from([0, 1]), Buffer.alloc(202, 255), Buffer.alloc(1), name, digest];
line("key", hex(der(r)));
line("invalid", hex("a"), hex(Buffer.concat(padded)), "the padding alone");

// No keys for it.
const point = Buffer.from(jwk(p).x, "base64url");
const n = Buffer.from(jwk(r).n, "base64url");
const url = (b) => b.toString("base64url") || "-";
line("wrong", "EC", url(point), url(point), "no point of the curve");
line("wrong", "EC", url(Buffer.alloc(32)), url(Buffer.alloc(32)), "zeros");
line("wrong", "EC", url(Buffer.alloc(32, 255)), jwk(p).y, "a number past the field");
line("wrong", "EC", url(point.subarray(1)), jwk(p).y, "31 bytes");
for (const e of [[], [0], [1], [2], [0, 0, 1], [1, 0, 0], [1, 0, 0, 0, 1]]) {
  line("wrong", "RSA", url(n), url(Buffer.from(e)), `an e of ${e}`);
}
line("wrong", "RSA", url(Buffer.concat([Buffer.from([0x7f]), n.subarray(1)])), "AQAB", "2047 bits");
line("wrong", "RSA", url(Buffer.concat([n.subarray(0, -1), Buffer.alloc(1)])), "AQAB", "an even n");
line("wrong", "RSA", url(Buffer.alloc(1025, 255)), "AQAB", "8200 bits");
line("key", hex(der(r)));
line("same", "RSA", url(Buffer.concat([Buffer.alloc(3), n])), url(Buffer.from([0, 1, 0, 1])));

const explicit = generateKeyPairSync("ec", { namedCurve: "P-256", paramEncoding: "explicit" });
const others = [ec("P-384"), ec("secp256k1"), ec("secp224r1"), explicit, rsa(1024), rsa(2040)];
others.push(generateKeyPairSync("ed25519"), generateKeyPairSync("rsa-pss", { modulusLength: 2048 }));
for (const k of others) line("bad", hex(der(k)), "another kind of key");
for (const k of keys) {
  const d = der(k);
  line("bad", hex(Buffer.concat([d, Buffer.alloc(1)])), "a byte after the key");
  for (let i = 0; i < d.length; i++) line("bad", hex(d.subarray(0, i)), `the first ${i} bytes`);
}
// A length, and a number, in more bytes than they need.
const d = der(r);
line("bad", hex(Buffer.concat([Buffer.from([0x30, 0x83, 0]), d.subarray(2)])), "a long length");
const list = Buffer.from(createPublicKey(r.publicKey.export({ type: "spki", format: "pem" })).export({ type: "pkcs1", format: "der" }));
line("bad", hex(list), "the numbers alone");
line("bad", "3084ffffffff", "a length past the end");

// More keys than are kept.
for (let i = 0; i < 150; i++) {
  const k = ec("P-256");
  line("many", hex(der(k)), hex(sign("sha256", Buffer.from("many"), k.privateKey)));
}
for (let i = 0; i < 300; i++) {
  const b = randomBytes(i % 20);
  line("text", b.toString("base64url") || "-", hex(b));
}

// A login token, and one that names another way to check it.
const part = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
for (const [alg, k] of [["ES256", p], ["RS256", r], ["none", p]]) {
  const signed = `${part({ alg, kid: alg })}.${part({ sub: "ada" })}`;
  line("token", hex(der(k)), `${signed}.${url(sign("sha256", Buffer.from(signed), raw(k.privateKey)))}`);
}
