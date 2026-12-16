## CLI (Track C)

- `vl check --codegen <file>` stores its validated module where `vl run` and `vl build` of that file look, so the next run or build of the unchanged program is a compile-cache hit; `--codegen` stays opt-in (owner ruling, recorded in docs/cli.md).
