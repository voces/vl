## Codegen, memory & runtime (Track B)

- **JS loader (#11295):** `js/loader.ts` loads a `vl build` module in any JS host: print and error sinks, an extern table with std defaults and every missing import named, memory views that follow growth, and UTF-8 text in and out (docs/guide/js-loader.md).
