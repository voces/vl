// Last-session persistence: one session in `localStorage`, the live buffers and the sample they
// came from, recorded on each debounced edit and restored on load. Picking another sample loads
// it fresh and makes it the session (`main.ts`'s `loadSample`). DOM-free apart from
// `localStorage`, so `verify.ts` checks the round-trip.

/** A single file's name + its current (possibly-modified) source. */
export type SessionFile = { name: string; source: string };

/** The live buffers at the last edit (`files`, what to show) and their sample's index. */
export type LastSession = {
  sampleIndex: number;
  files: SessionFile[];
};

const LAST_KEY = "vl-last-session";

const cloneFiles = (files: SessionFile[]): SessionFile[] =>
  files.map((f) => ({ name: f.name, source: f.source }));

/** Record the currently-open sample + its live (possibly-modified) buffers. */
export const saveLastSession = (session: LastSession): void => {
  try {
    localStorage.setItem(
      LAST_KEY,
      JSON.stringify({
        sampleIndex: session.sampleIndex,
        files: cloneFiles(session.files),
      }),
    );
  } catch {
    // Quota exceeded / storage disabled — persistence is best-effort.
  }
};

/** The last session, or null if none / malformed. */
export const loadLastSession = (): LastSession | null => {
  try {
    const raw = localStorage.getItem(LAST_KEY);
    if (raw === null) return null;
    const s = JSON.parse(raw) as LastSession;
    if (
      !s || typeof s.sampleIndex !== "number" ||
      !Array.isArray(s.files) || s.files.length === 0
    ) {
      return null;
    }
    for (const f of s.files) {
      if (typeof f?.name !== "string" || typeof f?.source !== "string") {
        return null;
      }
    }
    return { sampleIndex: s.sampleIndex, files: cloneFiles(s.files) };
  } catch {
    return null;
  }
};

/** The buffers a page load opens, the sample they belong to, and whether the load runs them. */
export type InitialLoad = { sampleIndex: number; files: SessionFile[]; runOnLoad: boolean };

/**
 * Resolve a page load by precedence: a shared link's source (`shared`, the decoded URL hash)
 * as sample 0's `entry` file, run once on load; else the `last` session; else sample 0. A
 * `last` whose sample no longer exists keeps its buffers under sample 0.
 */
export const initialLoad = (
  shared: string | null,
  last: LastSession | null,
  samples: readonly { files: readonly SessionFile[] }[],
  entry: string,
): InitialLoad => {
  if (shared === null && last !== null) {
    const sampleIndex = samples[last.sampleIndex] ? last.sampleIndex : 0;
    return { sampleIndex, files: cloneFiles(last.files), runOnLoad: false };
  }
  const files = samples[0]!.files.map((f) => ({
    name: f.name,
    source: shared !== null && f.name === entry ? shared : f.source,
  }));
  return { sampleIndex: 0, files, runOnLoad: shared !== null };
};

export const clearLastSession = (): void => {
  try {
    localStorage.removeItem(LAST_KEY);
  } catch {
    // best-effort
  }
};
