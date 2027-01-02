// Stands in for SDL3 where `window.vl` is tested: a screen and a clock that go as the test says, without a display.
// The clock goes on by 1 ms whenever the program has heard all events, which it asks for each millisecond, and by the width of an area
// in microseconds where one is filled. The window's title names the screen.
// It needs no header of SDL's, so an event is 128 bytes here, with its parts where SDL 3.4.22 has them.
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

static int64_t now_, shown, pictures, began;
static int refresh, tells, queue, needs, isLoud, isOpen, waits, isJustShown, isHidden, asked, isFull;
static char title_[64];
typedef struct { uint8_t b[128]; } Event;
#define PUT(e, type, at, value) (*(type *)((e)->b + (at)) = (value))
typedef struct { float x, y, w, h; } Area;
typedef struct { uint32_t display, format; int w, h; float density, rate; int above, below; uint64_t own; } ScreenMode;
static Event list[64];
static int count, next;

static void say(const char *what, double a, double b) { if (isLoud) printf("  %s %g %g\n", what, a, b); }
static Event *add(uint32_t type) { Event *e = &list[count++]; memset(e, 0, sizeof *e); PUT(e, uint32_t, 0, type); PUT(e, int64_t, 8, now_ + 5); return e; }

const char *SDL_GetError(void) { return "the stand-in says no"; }
static int mfi; static void openPads_(void);
bool SDL_SetHint(const char *name, const char *value) { if (!strcmp(name, "SDL_JOYSTICK_MFI")) { mfi = *value == '1'; say("Apple's pads", mfi, 0); } return true; }
bool SDL_InitSubSystem(uint32_t flags) { if (flags == 0x2000) openPads_(); return true; }
void SDL_QuitSubSystem(uint32_t flags) { say("quit", flags, 0); }
uint64_t SDL_GetTicksNS(void) { return now_; }
const char *SDL_GetBasePath(void) { return "/games/steps/"; }

void *SDL_CreateWindow(const char *title, int w, int h, uint64_t flags) {
  if (!strcmp(title, "none")) return NULL;
  snprintf(title_, sizeof title_, "%s", title); isLoud = strstr(title, "loud") != 0;
  refresh = 4170838; tells = 1; queue = needs = 0; now_ = 1000000; shown = pictures = 0; began = now_; isOpen = 1; waits = 0; count = next = 0; isHidden = isFull = 0;
  if (strstr(title, "queue")) queue = 1;
  if (strstr(title, "untold")) tells = 0;
  if (strstr(title, "60 Hz")) refresh = 16683350;
  if (strstr(title, "60.06 Hz")) refresh = 16650017;
  if (strstr(title, "stubborn")) needs = 6000000; // takes a picture only long before the screen shows it
  say("window", w, h); say("flags", flags, 0);
  return (void *)0x1000;
}
void SDL_DestroyWindow(void *w) { isOpen = 0; say("window gone", 0, 0); }
bool SDL_SetWindowTitle(void *w, const char *t) { if (isLoud) printf("  title %s\n", t); return true; }
bool SDL_SetWindowSize(void *w, int x, int y) { say("size", x, y); Event *e = add(519); PUT(e, int, 20, 2 * x); PUT(e, int, 24, 2 * y); asked = x; return true; }
bool SDL_GetWindowSizeInPixels(void *w, int *x, int *y) { *x = asked ? 2 * asked : 1280; *y = asked ? asked : 720; return true; }
float SDL_GetWindowPixelDensity(void *w) { return 2; }
uint64_t SDL_GetWindowFlags(void *w) { return isHidden ? 0x40 : 0; }
bool SDL_SetWindowFullscreen(void *w, bool full) { say("fullscreen", full, 0); if (full != isFull) add(full ? 535 : 536); isFull = full; return true; }
bool SDL_SetWindowFullscreenMode(void *w, const ScreenMode *m) { say("screen", m ? m->w : 0, m ? m->h : 0); return true; }
bool SDL_SetWindowRelativeMouseMode(void *w, bool on) { return !on; }

uint32_t SDL_GetDisplayForWindow(void *w) { return 7; }
static ScreenMode mode_;
const ScreenMode *SDL_GetCurrentDisplayMode(uint32_t d) {
  mode_ = (ScreenMode){ d, 0, 3840, 2160, 1, tells ? 239.8f : 0, tells ? 1000000000 : 0, tells ? refresh - 300 : 0, 0 };
  return d == 7 ? &mode_ : NULL;
}
const ScreenMode *SDL_GetDesktopDisplayMode(uint32_t d) { return SDL_GetCurrentDisplayMode(d); }
bool SDL_GetClosestFullscreenDisplayMode(uint32_t d, int w, int h, float rate, bool sharp, ScreenMode *out) {
  if (w > 3840) return false;
  *out = *SDL_GetCurrentDisplayMode(d); out->w = w; out->h = h; return true;
}

void *SDL_CreateRenderer(void *w, const char *name) { return (void *)0x2000; }
void SDL_DestroyRenderer(void *r) { say("renderer gone", 0, 0); }
const char *SDL_GetRendererName(void *r) { return strstr(title_, "metal") ? "metal" : "stand-in"; }
static void wait_(void) {
  int64_t at = now_ - began, k;
  if (queue) { if (at < shown * refresh) at = shown * (int64_t)refresh; k = at / refresh + 1; }
  else { k = (at + needs) / refresh + 1; at = k * refresh; }
  now_ = began + at; shown = k;
}
void *SDL_GetRenderMetalCommandEncoder(void *r) { wait_(); return NULL; }
bool SDL_SetRenderVSync(void *r, int on) { waits = on; return true; }
bool SDL_SetRenderDrawBlendMode(void *r, uint32_t m) { return true; }
bool SDL_SetRenderDrawColor(void *r, uint8_t a, uint8_t b, uint8_t c, uint8_t d) { say("color", a * 1000 + b, c * 1000 + d); return true; }
bool SDL_SetRenderScale(void *r, float x, float y) { say("scale", x, y); return true; }
bool SDL_RenderClear(void *r) { say("clear", 0, 0); return true; }
bool SDL_RenderFillRect(void *r, const Area *a) { say("fill at", a->x, a->y); say("  large", a->w, a->h); now_ += (int64_t)(a->w * 1000); return true; }
bool SDL_RenderDebugText(void *r, float x, float y, const char *t) { if (isLoud) printf("  text %s\n", t); say("  at", x, y); return true; }
bool SDL_RenderTextureRotated(void *r, void *t, const Area *from, const Area *to, double angle, const void *c, int f) {
  say("picture at", to->x, to->y); say("  large", to->w, to->h); say("  angle", angle, 0);
  if (from) { say("  from", from->x, from->y); say("  large", from->w, from->h); } return true;
}
bool SDL_RenderPresent(void *r) { if (waits && !strstr(title_, "metal")) wait_(); pictures++; isJustShown = 1; return true; }

void *SDL_CreateTexture(void *r, uint32_t f, int a, int w, int h) { return (void *)0x3000; }
bool SDL_UpdateTexture(void *t, const void *a, const void *p, int row) { const uint8_t *b = p; say("pixels", b[0], b[row - 1]); return true; }
void *SDL_CreateTextureFromSurface(void *r, void *s) { return (void *)0x3000; }
bool SDL_GetTextureSize(void *t, float *w, float *h) { *w = 32; *h = 16; return true; }
bool SDL_SetTextureBlendMode(void *t, uint32_t m) { return true; }
bool SDL_SetTextureScaleMode(void *t, int m) { say("smooth", m, 0); return true; }
bool SDL_SetTextureAlphaMod(void *t, uint8_t a) { say("alpha", a, 0); return true; }
void SDL_DestroyTexture(void *t) { say("picture gone", 0, 0); }
#ifndef OLD
void *SDL_LoadSurface(const char *file) { return strcmp(file, "a.png") ? NULL : (void *)0x4000; }
#endif
void SDL_DestroySurface(void *s) {}

bool SDL_PollEvent(Event *e) {
  if (next < count) { *e = list[next++]; return true; }
  count = next = 0;
  if (!isJustShown) now_ += 1000000;
  isJustShown = 0;
  return false;
}

// Pads: number 1 is a gamepad, and 2 one of six buttons and a hat. On the stand-in's Mac 3 is missing until Apple's interface is off.
static int mfi = 1, changes_, hasPads;
static uint16_t hid[2][64]; // vendor at byte 8, product at 10, usage page and usage at 48 and 50, the next one at 72
const char *SDL_GetPlatform(void) { return strstr(title_, "Mac") ? "macOS" : "Linux"; }
static void padHere(int id) { PUT(add(0x605), int, 16, id); }
static void openPads_(void) { hasPads = 1; padHere(1); padHere(2); if (!mfi) padHere(3); }
void SDL_free(void *p) {}
bool SDL_IsGamepad(uint32_t id) { return id == 1; }
void *SDL_OpenGamepad(uint32_t id) { say("open gamepad", id, 0); return (void *)0x5000; }
void *SDL_GetGamepadFromID(uint32_t id) { return (void *)0x5000; }
void SDL_CloseGamepad(void *p) { say("close gamepad", 0, 0); }
void *SDL_OpenJoystick(uint32_t id) { say("open pad", id, 0); return (void *)0x6000; }
void *SDL_GetJoystickFromID(uint32_t id) { return (void *)0x6000; }
int SDL_GetNumJoystickButtons(void *p) { return 6; }
void SDL_CloseJoystick(void *p) { say("close pad", 0, 0); }
const char *SDL_GetJoystickNameForID(uint32_t id) { return id == 1 ? "Gamepad" : "Dance pad"; }
uint16_t SDL_GetJoystickVendorForID(uint32_t id) { return 0x1000; }
uint16_t SDL_GetJoystickProductForID(uint32_t id) { return id; }
uint32_t *SDL_GetJoysticks(int *n) { static uint32_t ids[4]; ids[0] = 1; ids[1] = 2; ids[2] = mfi ? 0 : 3; return ids; }
uint32_t SDL_hid_device_change_count(void) { return changes_; }
void *SDL_hid_enumerate(uint16_t v, uint16_t p) {
  for (int i = 0; i < 2; i++) { hid[i][4] = 0x1000; hid[i][5] = i ? 3 : 2; hid[i][24] = 1; hid[i][25] = i ? 5 : 4; }
  *(void **)((char *)hid[0] + 72) = hid[1]; *(void **)((char *)hid[1] + 72) = NULL;
  return hid[0];
}
void SDL_hid_free_enumeration(void *p) { say("list given back", 0, 0); }

// Sound: a loudspeaker that takes 480 samples of each channel every 10 ms, from 30 ms after the first ones are there. The clock goes on by 1 ms
// whenever the program asks how much is queued.
static int64_t put_, taken_, next_; static int channels_, isHeld;
void *SDL_OpenAudioDeviceStream(uint32_t d, const int *spec, void *f, void *g) { channels_ = spec[1]; put_ = taken_ = 0; printf("  sound %x %d %d\n", spec[0], spec[1], spec[2]); return spec[1] == 7 ? NULL : (void *)0x7000; }
void SDL_DestroyAudioStream(void *s) { printf("  sound gone\n"); }
bool SDL_ResumeAudioStreamDevice(void *s) { isHeld = 0; next_ = now_ + 30000000; return true; }
bool SDL_PauseAudioStreamDevice(void *s) { isHeld = 1; return true; }
bool SDL_PutAudioStreamData(void *s, const float *a, int bytes) { if (put_ == taken_) next_ = now_ + 30000000; put_ += bytes / 4 / channels_; if (bytes) printf("  put %d bytes from %g\n", bytes, a[0]); return true; }
bool SDL_ClearAudioStream(void *s) { put_ = taken_ = 0; return true; }
bool SDL_FlushAudioStream(void *s) { printf("  that is all\n"); return true; }
bool SDL_SetAudioStreamGain(void *s, float g) { printf("  volume %g\n", g); return true; }
int SDL_GetAudioStreamQueued(void *s) {
  now_ += 1000000;
  while (!isHeld && now_ >= next_) { taken_ += put_ - taken_ < 480 ? put_ - taken_ : 480; next_ += 10000000; }
  return (put_ - taken_) * 4 * channels_;
}
static float samples_[8] = { 0.5f, 1 };
bool SDL_LoadWAV(const char *file, int *spec, void **data, uint32_t *bytes) { spec[0] = 0x8010; spec[1] = 1; spec[2] = 22050; *data = samples_; *bytes = 16; return !strcmp(file, "a.wav"); }
bool SDL_ConvertAudioSamples(const int *from, const void *a, int n, const int *to, void **out, int *m) {
  printf("  from %x %d %d, %d bytes, to %x %d %d\n", from[0], from[1], from[2], n, to[0], to[1], to[2]); *out = samples_; *m = 32; return true;
}

// For the test itself.
void stand_pads(void) {
  Event *e = add(0x651); PUT(e, int, 16, 1); PUT(e, uint8_t, 20, 11); // up on the gamepad, named and then not
  e = add(0x603); PUT(e, int, 16, 1); PUT(e, uint8_t, 20, 7);
  e = add(0x650); PUT(e, int, 16, 1); PUT(e, uint8_t, 20, 4); PUT(e, int16_t, 24, 32767);
  e = add(0x600); PUT(e, int, 16, 2); PUT(e, uint8_t, 20, 1); PUT(e, int16_t, 24, -32768);
  e = add(0x603); PUT(e, int, 16, 2); PUT(e, uint8_t, 20, 3);
  e = add(0x602); PUT(e, int, 16, 2); PUT(e, uint8_t, 20, 0); PUT(e, uint8_t, 21, 3); // up and right
  e = add(0x602); PUT(e, int, 16, 2); PUT(e, uint8_t, 20, 0); PUT(e, uint8_t, 21, 4); // down alone
  e = add(0x604); PUT(e, int, 16, 2); PUT(e, uint8_t, 20, 3);
  e = add(0x604); PUT(e, int, 16, 9); // a pad that isn't open
  PUT(add(0x606), int, 16, 2); PUT(add(0x606), int, 16, 1);
}
void stand_wait(void) { now_ += 1000000000; }
void stand_events(void) {
  Event *e = add(0x300); PUT(e, int, 24, 80); PUT(e, bool, 36, true);
  e = add(0x300); PUT(e, int, 24, 80); PUT(e, bool, 36, true); PUT(e, bool, 37, true);
  e = add(0x301); PUT(e, int, 24, 69);
  e = add(0x400); PUT(e, float, 28, 10); PUT(e, float, 32, 20); PUT(e, float, 36, -1.5f); PUT(e, float, 40, 3);
  e = add(0x401); PUT(e, uint8_t, 24, 3); PUT(e, float, 28, 11); PUT(e, float, 32, 21);
  e = add(0x402); PUT(e, uint8_t, 24, 1);
  e = add(0x403); PUT(e, float, 24, 1); PUT(e, float, 28, -2);
  add(527); add(526); add(0x900); add(0x100); // no focus, focus, the clipboard, closed
}
void stand_hide(bool hide) { isHidden = hide; }
int64_t stand_shown(void) { return (now_ - began) / refresh; } // refreshes of the screen so far
