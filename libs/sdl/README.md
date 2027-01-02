# A window for games, on SDL3

`window.vl` opens a window, draws in it, and hears the keyboard and the mouse, for native programs on Linux and macOS. It is made
to be copied beside a game, and the repository's tests cover it (`tests/vl-seed/sdl/`, over a stand-in for SDL3). The head of `window.vl` shows a whole game, and `example/steps.vl` is a small one.

| File | What it has |
| --- | --- |
| `window.vl` | all that a game uses |
| `c.vl` | the functions of SDL3 that `window.vl` calls |
| `layout.vl` | SDL3's numbers, and where its structs keep what is read; `layout.c` writes it from SDL's header |

## Where SDL3 comes from

SDL3 is a library of its own, which the game's author gives along. Versions 3.2 and later work, and `readPicture` needs 3.4.

- **Linux:** the file `libSDL3.so.0`, from the system's package (`libsdl3-0` in Debian and Ubuntu, from 26.04 on) or beside the program.
- **macOS:** `SDL3.framework` from the `.dmg` of [SDL's releases](https://github.com/libsdl-org/SDL/releases), beside the program, in `Frameworks` of its `.app` or in `/Library/Frameworks`.
  While you develop, Homebrew's `sdl3` is found too.

Without it `openWindow` gives a `WindowError` that says what is missing. SDL's license (zlib) allows all of this, also in a game that is sold.

## Limits

- On macOS the picture stands still while the player resizes the window.
- Pads and sound are not here.
- On Linux with X11, a screen that got another size in the mode `fullscreen` keeps it if the program is killed; `borderless` changes nothing.
- A slow frame holds back input, timers and sockets, which share one thread with it.
