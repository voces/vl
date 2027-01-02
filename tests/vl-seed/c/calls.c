// The library of `calls.vl`: each function answers so that an argument in the wrong place, or of the wrong width, shows.
#include <stdint.h>
#include <stdio.h>
#include <string.h>

typedef struct { uint32_t kind; uint32_t pad; double at; int64_t n; } Event;
static Event last = {7, 0, 1.5, -9};
static uint8_t *kept;

int8_t i8(int8_t x) { return x - 1; }
uint8_t u8(uint8_t x) { return x + 1; }
int16_t i16(int16_t x) { return x - 1; }
uint16_t u16(uint16_t x) { return x + 1; }
uint32_t u32(uint32_t x) { return x + 1; }
int64_t i64(int64_t x) { return x - 1; }
uint64_t u64(uint64_t x) { return x + 1; }
float f32(float x) { return x / 2; }
double f64(double x) { return x / 2; }
_Bool flip(_Bool x) { return !x; }

// Sixteen of every size in turn: more than fit in the registers of either kind.
double many(int8_t a, double b, int64_t c, float d, uint16_t e, double f, int32_t g, float h, int16_t i, double j,
            uint8_t k, float l, int64_t m, int8_t n, _Bool o, uint16_t p) {
  double v[] = {a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, p}, s = 0;
  for (int q = 0; q < 16; q++) s = s * 3 + v[q];
  return s;
}
float floats(float a, float b, float c, float d, float e, float f, float g, float h, float i, double j) {
  return a + 2 * b + 3 * c + 4 * d + 5 * e + 6 * f + 7 * g + 8 * h + 9 * i + 10 * j;
}

int32_t lengths(const char *a, const char *b) { return strlen(a) * 100 + (b ? (int)strlen(b) : -1); }
double sum(const float *a, const int16_t *b, int32_t n) {
  double s = a ? 0 : 1000;
  for (int i = 0; i < n; i++) s += (a ? a[i] : 0) * b[i];
  return s;
}
double sumPoints(const double *p, int32_t n) {
  double s = 0;
  for (int i = 0; i < n; i++) s += p[2 * i] * p[2 * i + 1];
  return s;
}
void fill(uint8_t *p, int32_t n) { for (int i = 0; i < n; i++) p[i] = i * i; }
void keep(uint8_t *p) { kept = p; }
int32_t count(void) { return ++kept[0]; }
int64_t through(uint8_t **p) { return **p; }

const Event *event(void) { return &last; }
const char *name(void) { return "na\xc3\xafve"; }
void *none(int32_t yes) { return yes ? &last : 0; }
const char *same(const char *s) { return s; }
int32_t deep(int32_t n) {
  volatile char b[4096];
  b[0] = 1;
  return n == 0 ? 0 : deep(n - 1) + b[0];
}

// Results that the program has types of its own for, 0 among them.
long low(long x) { return x; }
unsigned long high(unsigned long x) { return x; }
int mode(int x) { return x; }
float halfOf(float x) { return x / 2; }
double thirdOf(double x) { return x / 3; }
int64_t total(const long *p, int n) { int64_t s = 0; for (int i = 0; i < n; i++) s += p[i]; return s; }

typedef struct { const char *name; long size; } Entry;
static Entry entry = {"entry", -2};
const Entry *entryAt(void) { return &entry; }
int opens(void **out) { *out = &entry; return 0; }
static const char *held;
void hold(const char *s) { held = s; }
const char *heldNow(void) { return held; }
uint8_t *endOf(uint8_t *p, int n) { return p + n; }
void says(const char *s) { printf("%s, says C\n", s); }
