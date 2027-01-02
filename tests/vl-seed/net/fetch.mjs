// A server for fetch.vl: what it answers to a path, to the byte. `node fetch.mjs <folder>` has the certificates there and writes
// its ports to `ports`: of HTTP twice, of TLS with each certificate, and of one that breaks TLS. It ends when its input does.
import { connect, createServer } from "node:net";
import { createServer as createSecure } from "node:tls";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";

const dir = process.argv[2];
const ports = [];
const sized = (body, head = "") => `HTTP/1.1 200 OK\r\ncontent-length: ${Buffer.byteLength(body)}\r\n${head}\r\n${body}`;
const moved = (status, to) => `HTTP/1.1 ${status} Moved\r\nlocation: ${to}\r\ncontent-length: 4\r\n\r\ngone`;
const packed = (body) => Buffer.concat([
  Buffer.from(`HTTP/1.1 200 OK\r\ncontent-encoding: gzip\r\ncontent-length: ${body.length}\r\n\r\n`, "latin1"),
  body,
]);
const answers = {
  "/plain": sized("plain"),
  "/no-version": "HTTP/1.z 200 OK\r\ncontent-length: 2\r\n\r\nok",
  "/404": "HTTP/1.1 404 Not Found\r\ncontent-length: 4\r\n\r\nnone",
  "/wordless": "HTTP/1.1 200\r\ncontent-length: 2\r\n\r\nok",
  "/empty": "HTTP/1.1 204 No Content\r\n\r\n",
  "/same": "HTTP/1.1 304 Not Modified\r\ncontent-length: 9\r\n\r\n",
  "/early": "HTTP/1.1 103 Early Hints\r\nlink: </a>\r\n\r\n" + sized("early"),
  "/small-gzip": packed(gzipSync("plain")),
  "/flushed": packed(Buffer.concat(Array.from({ length: 1000 }, () => gzipSync("ab")))),
  "/soon": "HTTP/1.1 103 Early Hints\r\n\r\n".repeat(3000) + sized("soon"),
  "/old": "HTTP/1.0 200 OK\r\n\r\ntill the end",
  "/chunks": "HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\n3;a=b\r\nabc\r\n0A\r\n0123456789\r\n0\r\nx: y\r\n\r\n",
  "/headers": "HTTP/1.1 200 OK\r\nX-A: 1\r\nx-a:  2\r\nset-cookie: a=1, b\r\nSet-Cookie: c=2\r\nx-e: \xc3\xa9\r\ncontent-length: 0\r\n\r\n",
  "/gzip": packed(gzipSync("unpacked ".repeat(1000))),
  "/bomb": packed(gzipSync(Buffer.alloc(100000))),
  "/bad-gzip": packed(Buffer.from("no gzip")),
  "/more": "HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nokHTTP/1.1 500 No\r\n\r\n",
  // What is no whole answer, or could be read in two ways.
  "/cut": "HTTP/1.1 200 OK\r\ncontent-length: 9\r\n\r\ncut",
  "/cut-chunks": "HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\n5\r\nabcde\r\n",
  "/cut-head": "HTTP/1.1 200 OK\r\ncontent-le",
  "/nothing": "",
  "/two-lengths": "HTTP/1.1 200 OK\r\ncontent-length: 2\r\ncontent-length: 3\r\n\r\nabc",
  "/both": "HTTP/1.1 200 OK\r\ncontent-length: 3\r\ntransfer-encoding: chunked\r\n\r\n5\r\nabcde\r\n0\r\n\r\n",
  "/no-length": "HTTP/1.1 200 OK\r\ncontent-length: -2\r\n\r\nabc",
  "/bad-chunk": "HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\nxyz\r\nabc\r\n0\r\n\r\n",
  "/long-chunk": "HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\n2\r\nabc\r\n0\r\n\r\n",
  "/no-colon": "HTTP/1.1 200 OK\r\nno colon\r\ncontent-length: 2\r\n\r\nok",
  "/line-feed": "HTTP/1.1 200 OK\ncontent-length: 2\n\nok",
  "/other-coding": "HTTP/1.1 200 OK\r\ntransfer-encoding: gzip\r\n\r\nok",
  "/no-http": "hello\r\n\r\n",
  "/short": "HTTP/1.\r\n\r\n",
  "/no-status": "HTTP/1.1\r\n\r\n",
  "/blank": "\r\n\r\n\r\n",
  "/100-headers": "HTTP/1.1 200 OK\r\n" + Array.from({ length: 99 }, (_, i) => `x-${i}: 1\r\n`).join("") + "content-length: 0\r\n\r\n",
  "/101-headers": "HTTP/1.1 200 OK\r\n" + Array.from({ length: 100 }, (_, i) => `x-${i}: 1\r\n`).join("") + "content-length: 0\r\n\r\n",
  "/long-head": `HTTP/1.1 200 OK\r\nx: ${"x".repeat(100000)}\r\ncontent-length: 2\r\n\r\nok`,
  // Ways on.
  "/a/b/up": moved(302, "../c/./d?e=/../f#g"),
  "/long-move": "HTTP/1.1 302 Found\r\nlocation: /plain\r\ncontent-encoding: gzip\r\ncontent-length: 4000\r\n\r\n" + "-".repeat(4000),
  "/query": moved(302, "?echo"),
  "/301": moved(301, "/echo"),
  "/303": moved(303, "/echo"),
  "/307": moved(307, "/echo"),
  "/308": moved(308, "/echo"),
  "/loop": moved(302, "/loop"),
  "/to-ftp": moved(302, "ftp://127.0.0.1/"),
  "/no-way": "HTTP/1.1 302 Found\r\ncontent-length: 4\r\n\r\nstay",
};

function serve(c) {
  let got = Buffer.alloc(0);
  c.on("error", () => {});
  const take = (b) => {
    got = Buffer.concat([got, b]);
    // A hello of TLS is no request.
    if (got[0] === 22) return c.end("HTTP/1.1 400 Bad Request\r\n\r\n");
    const end = got.indexOf("\r\n\r\n");
    if (end < 0) return;
    const head = got.subarray(0, end).toString("latin1");
    const length = Number(/^content-length: *(\d+)$/im.exec(head)?.[1] ?? 0);
    if (got.length < end + 4 + length) return;
    c.off("data", take);
    c.resume();
    const path = head.split(" ")[1];
    if (path === "/elsewhere") return c.end(moved(302, `http://127.0.0.1:${ports[1]}/echo`));
    if (path === "/to-plain") return c.end(moved(307, `http://127.0.0.1:${ports[0]}/echo`));
    // All goes on to another port, and back.
    const port = Number(/^\/relay\/(\d+)/.exec(path)?.[1]);
    if (port) {
      const to = connect(port, "127.0.0.1", () => to.write(got));
      to.on("error", () => c.destroy());
      return c.pipe(to).pipe(c);
    }
    // It agrees to a WebSocket and ends without a goodbye of its own.
    if (path === "/leaves") {
      const key = /^sec-websocket-key: *(\S+)/im.exec(head)[1];
      const sign = createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
      return c.end(`HTTP/1.1 101 x\r\nupgrade: websocket\r\nconnection: upgrade\r\nsec-websocket-accept: ${sign}\r\n\r\n`);
    }
    if (path === "/never") return c.write("HTTP/1.1 200 OK\r\ncontent-length: 9\r\n\r\nne");
    if (path === "/torn") return c.write("HTTP/1.1 200 OK\r\n\r\nhalf", () => c.destroy());
    if (path === "/silent") return;
    if (path === "/slow") return setTimeout(() => c.end(sized("slow")), 500);
    if (path === "/large") return c.end(sized("large ".repeat(1000000)));
    if (path === "/bytes") {
      // Each byte by itself.
      const all = Buffer.from(answers["/chunks"]);
      let i = 0;
      const next = () => (i < all.length ? c.write(all.subarray(i, ++i), () => setImmediate(next)) : c.end());
      return next();
    }
    if (answers[path] !== undefined) return c.end(Buffer.from(answers[path], "latin1"));
    // The request, as far as every client sends the same.
    const own = ["host", "content-type", "content-length", "authorization", "cookie", "x-own", "expect"].map((n) => {
      const all = [...head.matchAll(new RegExp(`^${n}: *(.*)$`, "gim"))].map((m) => m[1].replace(/:\d+$/, ""));
      return all.length ? `; ${n} ${all.join("|")}` : "";
    });
    c.end(sized(`${head.split(" HTTP")[0]}${own.join("")}; ${got.subarray(end + 4).toString("latin1").slice(0, 20)}`));
  };
  c.on("data", take);
}

const listen = (server) => new Promise((done) => server.listen(0, "127.0.0.1", () => done(server.address().port)));
for (let i = 0; i < 2; i++) ports.push(await listen(createServer({ noDelay: true }, serve)));
for (const name of ["good", "expired", "foreign", "other", "holder"]) {
  ports.push(await listen(createSecure({ cert: readFileSync(`${dir}/${name}.pem`), key: readFileSync(`${dir}/key.pem`) }, serve)));
}
// Passes on to the first with TLS until much has come. Then it reads no more, and sends what isn't TLS.
ports.push(await listen(createServer((c) => {
  const to = connect(ports[2], "127.0.0.1");
  let count = 0;
  for (const s of [c, to]) s.on("error", () => {});
  to.on("data", (b) => c.write(b));
  c.on("data", (b) => {
    count += b.length;
    if (count < 100000) return to.write(b);
    c.pause();
    to.destroy();
    c.write("no TLS");
  });
})));
writeFileSync(`${dir}/ports.new`, `${ports.join(" ")}\n`);
renameSync(`${dir}/ports.new`, `${dir}/ports`);
process.stdin.on("end", () => process.exit(0)).resume();
