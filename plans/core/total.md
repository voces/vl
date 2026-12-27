# New core: lines, chapter by chapter

For Stop 1. As of 2026-12-25. Whoever changes a chapter's figure changes it here too. Tests aren't counted.

| | Chapter | Planned | Now expected | Range | What the figure rests on |
|---|---|---:|---:|---|---|
| 1 | Types and storage | 3,000 | **4,642** | | Built and merged |
| 2 | The walk | 6,000 | **6,825** | | Built and merged (#13971: 4,460, #13994: 2,365), several modules and reuse in memory included. 146 more outside `compiler/core/` |
| 2a | Changes in the shared code generator | none | **650** | | Built and merged (#13953), net, outside `compiler/core/` |
| 3 | Lists, maps, records | 6,000 | **7,400** | 5,050 to 9,000 | Tried: 5,330 from throwaway code, 2,050 guessed |
| | **Stop 1** (chapters 1 to 3, without 2a) | **15,000** | **17,000 to 21,000** | | The rows above add up to 18,042. Chapter 2 is the open part |
| 4 | Unions, facts, function values | 8,000 | **8,800** | 4,700 to 12,300 | Tried: 7,700 from throwaway code, the rest guessed. The five rules (C135) add 900 |
| 5 | Start order, std, the rest of the language | 7,000 | **4,400** | see its page | Planned in `chapter-5-build.md` (C123). Start order tried |
| 6 | Errors | 15,000 to 40,000 | **12,300** | 7,000 to 18,500, stops and asks at 16,000 | Tried: 6,000 from throwaway code (the rule, five of 22 groups of messages, ten of 18 typed warnings), the rest guessed |
| 7 | The compiler itself, and the switch | 5,000 | **6,000** | 3,500 to 9,000 | The trial takes all 460 modules, so nothing for the source. The editor's questions (3,100) are priced per part, partly tried (`editor-questions.md`, C140). The driver (1,500) and the rest are guessed (`chapter-7-compiler.md`, C132) |
| | **All** | **50,000 to 75,000** | **about 50,000** | | |

**How to read it**

- **From throwaway to finished code** the expected figures of chapters 3 to 6 use 2.6 for what is measured, the ratio chapter 1 came out at. It is the only one there is. Chapter 2 had no throwaway code, so it gives no second ratio; it came out 14% over its plan. Each 0.1 of the ratio moves chapters 3, 4 and 6 together by about 950 lines.
- **Counted at 1232c515a6** (2026-12-25, master with batch 6 and #14040), `compiler/core/`, 31,809 lines in all, each file under one chapter:

  | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
  |---:|---:|---:|---:|---:|---:|---:|
  | 5,502 | 12,400 | 4,596 | 1,214 | 3,704 | 3,195 | 1,198 |

  Chapters 1 to 3 together: 22,498. Files of chapters 1 and 2 also hold lines that later chapters added to them, so those two look larger and the later ones smaller than they are. Outside `compiler/core/`: `ir_unit.vl` 852, `ir_const_list.vl` 73.
- **Chapter 6** no longer counts messages that only today's storage needs, and leaves the rules for start order, function values and shared containers to chapters 3 to 5 (`chapter-6-errors.md`, part 4).
- **Said once (C153):** #13993 and #14023 take 262 lines out of chapters 1 to 3; the figures above are from before.
- **No line cap** (Robert, 2026-12-24 19:33Z: "I wouldn't worry about a line cap count. You can raise or remove."). The figures above are estimates. A chapter that runs well past its own explains why in its report; that alone doesn't stop it.
- **After the switch:** today's core, about 400,000 lines, goes in one change (`compiler-redesign/after-a1.md`).
