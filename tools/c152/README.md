# C152: checks for code kept between builds of the new core
Copy `tools/core-tests/chapter-2/reuse/` and these files into `<repo>/tools/reuse/`, then `vl build` each and run it.
- `reuse.vl <seed> <edits>`: random edits of generated programs, kept against fresh, with how many functions were generated.
- `pairs.vl <list> <seed> <edits each>`: the same over repo programs. Every function whose key stayed is also generated anew and compared. A fourth argument names each program as it starts.
- `big.vl <modules> <functions>`: times on a large program.
- `loop.sh <list> <seed>`: `pairs` over a list of programs, going on after one that crashes the core. `run2.sh` starts three of them and three `reuse` runs (about 20 minutes).
- `review/`: the two reviews' programs. `tok.py` changes one word at a time in functions over maps and sets; it finds a fault in one kind of statement that the random runs miss.
