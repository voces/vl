// Read a module's import and export sections and its function names straight from the bytes, so a
// test can assert ABI shape without handing the module to an engine.

/** One export-section entry: its public name, kind (0 func, 1 table, 2 memory, 3 global, 4 tag)
 * and the index it names in that kind's index space. */
export type ExportEntry = { name: string; kind: number; index: number };

/** One import-section entry: the module and field it names, and its kind (as `ExportEntry`). */
export type ImportEntry = { module: string; name: string; kind: number };

/** A cursor over the module bytes; every read advances it. */
const reader = (bytes: Uint8Array, at = 0) => {
  let p = at;
  const uleb = (): number => {
    let r = 0, s = 0;
    for (;;) {
      const b = bytes[p++];
      r += (b & 0x7f) * 2 ** s;
      if ((b & 0x80) === 0) return r;
      s += 7;
    }
  };
  const name = (): string => {
    const n = uleb();
    const text = new TextDecoder().decode(bytes.subarray(p, p + n));
    p += n;
    return text;
  };
  return { uleb, name, byte: () => bytes[p++], pos: () => p, seek: (q: number) => (p = q) };
};

/** Each section's id and payload range, in module order. */
const sections = (bytes: Uint8Array): { id: number; start: number; end: number }[] => {
  const r = reader(bytes, 8);
  const out = [];
  while (r.pos() < bytes.length) {
    const id = r.byte();
    const size = r.uleb();
    out.push({ id, start: r.pos(), end: r.pos() + size });
    r.seek(r.pos() + size);
  }
  return out;
};

/** The export section's entries, in section order; empty when the module exports nothing. */
export const exportEntries = (bytes: Uint8Array): ExportEntry[] => {
  const sec = sections(bytes).find((s) => s.id === 7);
  if (!sec) return [];
  const r = reader(bytes, sec.start);
  return Array.from({ length: r.uleb() }, () => {
    const name = r.name();
    return { name, kind: r.byte(), index: r.uleb() };
  });
};

/** The import section's entries, in section order; empty when the module imports nothing. */
export const importEntries = (bytes: Uint8Array): ImportEntry[] => {
  const sec = sections(bytes).find((s) => s.id === 2);
  if (!sec) return [];
  const r = reader(bytes, sec.start);
  // A value type: one byte, or a `ref`/`ref null` prefix and its heap type (a signed LEB).
  const valType = () => {
    const t = r.byte();
    if (t === 0x63 || t === 0x64) r.uleb();
  };
  const limits = () => {
    const flags = r.byte();
    r.uleb();
    if (flags & 1) r.uleb();
  };
  return Array.from({ length: r.uleb() }, () => {
    const module = r.name();
    const name = r.name();
    const kind = r.byte();
    if (kind === 0) r.uleb();
    else if (kind === 1) (valType(), limits());
    else if (kind === 2) limits();
    else if (kind === 3) (valType(), r.byte());
    else if (kind === 4) (r.byte(), r.uleb());
    else throw new Error(`importEntries: import \`${module}.${name}\` has unknown kind ${kind}`);
    return { module, name, kind };
  });
};

/** Function index → name, from the `name` custom section (a `--names` build); empty without it. */
export const functionNames = (bytes: Uint8Array): Map<number, string> => {
  const names = new Map<number, string>();
  for (const sec of sections(bytes).filter((s) => s.id === 0)) {
    const r = reader(bytes, sec.start);
    if (r.name() !== "name") continue;
    while (r.pos() < sec.end) {
      const sub = r.byte();
      const size = r.uleb();
      const end = r.pos() + size;
      if (sub === 1) {
        const n = r.uleb();
        for (let i = 0; i < n; i++) names.set(r.uleb(), r.name());
      }
      r.seek(end);
    }
  }
  return names;
};
