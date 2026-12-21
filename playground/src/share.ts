/// <reference lib="dom" />
// Share links (E4): the URL hash carries the entry source as `#v1:<base64>` of its UTF-8 bytes
// deflate-raw compressed with CompressionStream, or `#v0:<base64>` uncompressed where
// CompressionStream is missing. Both decode on load.

const PREFIX_DEFLATE = "v1:";
const PREFIX_PLAIN = "v0:";


// A copy backed by a plain `ArrayBuffer`, the type `WritableStreamDefaultWriter.write()` takes.
const textEncode = (s: string): Uint8Array<ArrayBuffer> =>
  new TextEncoder().encode(s).slice() as Uint8Array<ArrayBuffer>;

const toBase64 = (buf: Uint8Array): string => {
  // btoa requires a binary string.
  let bin = "";
  for (const b of buf) bin += String.fromCharCode(b);
  return btoa(bin);
};

const compress = async (data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> => {
  const cs = new CompressionStream("deflate-raw");
  const writer = cs.writable.getWriter();
  writer.write(data);
  writer.close();
  const chunks: Uint8Array[] = [];
  const reader = cs.readable.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.length; }
  return out;
};

/** Encode `source` into a URL hash fragment string (including the leading `#`). */
export const encodeSource = async (source: string): Promise<string> => {
  const raw = textEncode(source);
  try {
    const compressed = await compress(raw);
    return "#" + PREFIX_DEFLATE + toBase64(compressed);
  } catch {
    // Fall back to plain base64 if CompressionStream is broken/unavailable.
    return "#" + PREFIX_PLAIN + toBase64(raw);
  }
};


const fromBase64 = (b64: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf as Uint8Array<ArrayBuffer>;
};

const decompress = async (data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> => {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  writer.write(data);
  writer.close();
  const chunks: Uint8Array[] = [];
  const reader = ds.readable.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.length; }
  return out;
};

/** The source a URL hash encodes, or `null` when it is absent or malformed. */
export const decodeHash = async (hash: string): Promise<string | null> => {
  if (!hash || hash === "#") return null;
  const fragment = hash.startsWith("#") ? hash.slice(1) : hash;
  try {
    if (fragment.startsWith(PREFIX_DEFLATE)) {
      const b64 = fragment.slice(PREFIX_DEFLATE.length);
      const compressed = fromBase64(b64);
      const decompressed = await decompress(compressed);
      return new TextDecoder().decode(decompressed);
    }
    if (fragment.startsWith(PREFIX_PLAIN)) {
      const b64 = fragment.slice(PREFIX_PLAIN.length);
      return new TextDecoder().decode(fromBase64(b64));
    }
  } catch {
    // Malformed payload — fall through and return null.
  }
  return null;
};
