// A name server that is right, wrong, slow or silent, by the first part of the name asked for, at UDP and TCP of two
// addresses of this machine. `std:net` has no datagrams to write it in vl. Prints its port, and ends with its input.
import { createSocket } from "node:dgram";
import { createServer } from "node:net";

const FAILED = 2, NO_NAME = 3, CUT = 0x200;
const here = [127, 0, 0, 1];
// A record for the name at `at`: 12 is the one asked for.
const record = (type, data, at = 12) => Buffer.from([0xc0, at, 0, type, 0, 1, 0, 0, 0, 9, 0, data.length, ...data]);
const reply = (q, records, flags = 0) => {
  const b = Buffer.concat([q, ...records]);
  b.writeUInt16BE(0x8180 | flags, 2);
  b.writeUInt16BE(records.length, 6);
  return b;
};

// What server 1 or 2 says to `q`: messages, each sent by itself.
function answers(server, q, isTcp) {
  const labels = [];
  let at = 12;
  while (q[at] > 0) {
    labels.push(q.toString("latin1", at + 1, at + 1 + q[at]));
    at += q[at] + 1;
  }
  const isFour = q[at + 2] === 1;
  const good = reply(q, isFour ? [record(1, here)] : []);
  switch (labels.join(".")) {
    case "right.test": case "box.corp.test": case "late.corp.corp.test":
      return [good];
    case "capitals.test": {
      const b = Buffer.from(good);
      b.write("CAPITALS", 13, "latin1");
      return [b];
    }
    case "alias.test":
      // Another name, which the address belongs to, and a text beside them.
      return [reply(q, [record(5, [1, 120, 0xc0, 18]), record(16, [1, 65]), ...(isFour ? [record(1, here, 42)] : [])])];
    case "two.test":
      return [reply(q, isFour ? [record(1, [127, 0, 0, 9]), record(1, here)] : [])];
    case "nosix.test":
      return isFour ? [good] : [];
    case "late.test":
      // The address comes 300 ms after the answer that there is none of IPv6.
      return [good];
    case "badsix.test":
      return isFour ? [good] : [reply(q, [], FAILED)];
    case "second.test":
      return server === 2 ? [good] : [reply(q, [], FAILED)];
    case "odd.test":
      return server === 2 ? [good] : [Buffer.concat([q.subarray(0, 2), Buffer.from([0x80, 1, 0, 0, 0, 0, 0, 0, 0, 0])])];
    case "waits.test":
      return server === 2 ? [good] : [];
    case "forged.test": {
      const id = Buffer.from(good), name = Buffer.from(good), asks = Buffer.from(good);
      id[0] ^= 1;
      name[13] ^= 1;
      asks[2] = 1;
      return [Buffer.alloc(0), good.subarray(0, 5), good.subarray(0, 20), id, name, asks, good];
    }
    case "cut.test":
      return [isTcp ? good : reply(q, [], CUT)];
    case "broken.test": {
      const b = reply(q, [record(1, here)]);
      b[b.length - 5] = 200;
      return [b];
    }
    case "empty.test":
      return [reply(q, [])];
    case "fails.test":
      return [reply(q, [], FAILED)];
    case "silent.test":
      return [];
    default:
      return [reply(q, [], NO_NAME)];
  }
}

const servers = [];
function open(k, port) {
  const host = `127.0.0.${k}`;
  const tcp = createServer((c) => {
    c.on("error", () => {});
    c.once("data", (b) => {
      for (const a of answers(k, b.subarray(2), true)) {
        c.write(Buffer.from([a.length >> 8]));
        setTimeout(() => c.write(Buffer.concat([Buffer.from([a.length & 255]), a])), 20);
      }
    });
  });
  servers.push(tcp);
  tcp.listen(port, host, () => {
    const at = tcp.address().port;
    const udp = createSocket("udp4");
    udp.on("message", (q, from) => {
      const late = q.includes("late\x04test") && q[q.length - 3] === 1 ? 300 : 0;
      for (const a of answers(k, q, false)) setTimeout(() => udp.send(a, from.port, from.address), late);
    });
    udp.bind(at, host, () => k === 1 ? open(2, at) : console.log(at));
  });
}
open(1, 0);
process.stdin.on("end", () => process.exit(0)).resume();
