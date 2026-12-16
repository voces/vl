## Infrastructure (Track F)

- `scripts/warm-seed.sh` also warms `std:wasm`'s guest-engine form of the seed, so the first `compileWasm` of the seed after a warm loads it from the seed cache (about 30 CPU-s to 0.3).
