// Writes `layout.vl`: SDL3's constants, and where its structs keep what the library reads, as SDL's own header has them.
//
//     cc -o /tmp/layout libs/sdl/layout.c $(pkg-config --cflags sdl3) && /tmp/layout > libs/sdl/layout.vl
#include <SDL3/SDL.h>
#include <stddef.h>
#include <stdio.h>

#define NUMBER(name, value) printf("export const %s = %lld\n", name, (long long)(value))
#define AT(name, type, field) NUMBER(name, offsetof(type, field))
#define SAME(a, x, b, y) _Static_assert(offsetof(a, x) == offsetof(b, y), #a " and " #b)
// A flat type of vl has no gaps, so each field has to follow the one before it.
#define FIELD(type, field, kind) \
  do { if (offsetof(type, field) != at) { fprintf(stderr, "a gap before " #type "." #field "\n"); return 1; } \
    at += sizeof(((type *)0)->field); printf("  " #field ": " kind ",\n"); } while (0)

int main(void) {
  size_t at = 0;
  printf("// Written by `layout.c` from the header of SDL %d.%d.%d: do not edit.\n\n", SDL_MAJOR_VERSION, SDL_MINOR_VERSION, SDL_MICRO_VERSION);
  NUMBER("INIT_VIDEO", SDL_INIT_VIDEO);
  NUMBER("INIT_PADS", SDL_INIT_GAMEPAD);
  NUMBER("INIT_AUDIO", SDL_INIT_AUDIO);
  NUMBER("PLAYBACK", SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK);
  NUMBER("SAMPLES_F32", SDL_AUDIO_F32);
  AT("SPEC_FORMAT", SDL_AudioSpec, format);
  AT("SPEC_CHANNELS", SDL_AudioSpec, channels);
  AT("SPEC_RATE", SDL_AudioSpec, freq);
  NUMBER("WINDOW_RESIZABLE", SDL_WINDOW_RESIZABLE);
  NUMBER("WINDOW_HIGH_PIXEL_DENSITY", SDL_WINDOW_HIGH_PIXEL_DENSITY);
  NUMBER("WINDOW_FULLSCREEN", SDL_WINDOW_FULLSCREEN);
  NUMBER("WINDOW_UNSEEN", SDL_WINDOW_OCCLUDED | SDL_WINDOW_HIDDEN | SDL_WINDOW_MINIMIZED);
  NUMBER("PIXELS_RGBA", SDL_PIXELFORMAT_RGBA32);
  NUMBER("TEXTURE_STATIC", SDL_TEXTUREACCESS_STATIC);
  NUMBER("SCALE_NEAREST", SDL_SCALEMODE_NEAREST);
  NUMBER("SCALE_LINEAR", SDL_SCALEMODE_LINEAR);
  NUMBER("BLEND", SDL_BLENDMODE_BLEND);
  printf("\n");
  NUMBER("QUIT", SDL_EVENT_QUIT);
  NUMBER("SCREEN_MODE", SDL_EVENT_DISPLAY_CURRENT_MODE_CHANGED);
  NUMBER("WINDOW_SCREEN", SDL_EVENT_WINDOW_DISPLAY_CHANGED);
  NUMBER("WINDOW_PIXELS", SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED);
  NUMBER("WINDOW_FOCUS", SDL_EVENT_WINDOW_FOCUS_GAINED);
  NUMBER("WINDOW_NO_FOCUS", SDL_EVENT_WINDOW_FOCUS_LOST);
  NUMBER("WINDOW_ENTERS", SDL_EVENT_WINDOW_ENTER_FULLSCREEN);
  NUMBER("WINDOW_LEAVES", SDL_EVENT_WINDOW_LEAVE_FULLSCREEN);
  NUMBER("KEY_DOWN", SDL_EVENT_KEY_DOWN);
  NUMBER("KEY_UP", SDL_EVENT_KEY_UP);
  NUMBER("MOUSE_MOVES", SDL_EVENT_MOUSE_MOTION);
  NUMBER("MOUSE_DOWN", SDL_EVENT_MOUSE_BUTTON_DOWN);
  NUMBER("MOUSE_UP", SDL_EVENT_MOUSE_BUTTON_UP);
  NUMBER("MOUSE_WHEEL", SDL_EVENT_MOUSE_WHEEL);
  NUMBER("PAD_AXIS", SDL_EVENT_JOYSTICK_AXIS_MOTION);
  NUMBER("PAD_HAT", SDL_EVENT_JOYSTICK_HAT_MOTION);
  NUMBER("PAD_DOWN", SDL_EVENT_JOYSTICK_BUTTON_DOWN);
  NUMBER("PAD_UP", SDL_EVENT_JOYSTICK_BUTTON_UP);
  NUMBER("PAD_ADDED", SDL_EVENT_JOYSTICK_ADDED);
  NUMBER("PAD_REMOVED", SDL_EVENT_JOYSTICK_REMOVED);
  NUMBER("GAMEPAD_AXIS", SDL_EVENT_GAMEPAD_AXIS_MOTION);
  NUMBER("GAMEPAD_DOWN", SDL_EVENT_GAMEPAD_BUTTON_DOWN);
  NUMBER("GAMEPAD_UP", SDL_EVENT_GAMEPAD_BUTTON_UP);
  printf("\n");
  NUMBER("EVENT_BYTES", sizeof(SDL_Event));
  AT("EVENT_KIND", SDL_Event, type);
  AT("EVENT_TIME", SDL_CommonEvent, timestamp);
  AT("WINDOW_WIDTH", SDL_WindowEvent, data1);
  AT("WINDOW_HEIGHT", SDL_WindowEvent, data2);
  AT("KEY_CODE", SDL_KeyboardEvent, scancode);
  AT("KEY_REPEATS", SDL_KeyboardEvent, repeat);
  AT("MOVE_X", SDL_MouseMotionEvent, x);
  AT("MOVE_Y", SDL_MouseMotionEvent, y);
  AT("MOVE_DX", SDL_MouseMotionEvent, xrel);
  AT("MOVE_DY", SDL_MouseMotionEvent, yrel);
  AT("BUTTON_NUMBER", SDL_MouseButtonEvent, button);
  AT("BUTTON_X", SDL_MouseButtonEvent, x);
  AT("BUTTON_Y", SDL_MouseButtonEvent, y);
  AT("WHEEL_X", SDL_MouseWheelEvent, x);
  AT("WHEEL_Y", SDL_MouseWheelEvent, y);
  // The events of a gamepad have their parts at the same places.
  SAME(SDL_JoyButtonEvent, which, SDL_GamepadButtonEvent, which);
  SAME(SDL_JoyButtonEvent, button, SDL_GamepadButtonEvent, button);
  SAME(SDL_JoyAxisEvent, which, SDL_GamepadAxisEvent, which);
  SAME(SDL_JoyAxisEvent, axis, SDL_GamepadAxisEvent, axis);
  SAME(SDL_JoyAxisEvent, value, SDL_GamepadAxisEvent, value);
  SAME(SDL_JoyButtonEvent, which, SDL_JoyAxisEvent, which);
  SAME(SDL_JoyButtonEvent, which, SDL_JoyHatEvent, which);
  SAME(SDL_JoyButtonEvent, which, SDL_JoyDeviceEvent, which);
  AT("PAD_ID", SDL_JoyButtonEvent, which);
  AT("PAD_BUTTON_NUMBER", SDL_JoyButtonEvent, button);
  AT("PAD_AXIS_NUMBER", SDL_JoyAxisEvent, axis);
  AT("PAD_AXIS_VALUE", SDL_JoyAxisEvent, value);
  AT("PAD_HAT_NUMBER", SDL_JoyHatEvent, hat);
  AT("PAD_HAT_VALUE", SDL_JoyHatEvent, value);
  AT("HID_VENDOR", SDL_hid_device_info, vendor_id);
  AT("HID_PRODUCT", SDL_hid_device_info, product_id);
  AT("HID_USAGE_PAGE", SDL_hid_device_info, usage_page);
  AT("HID_USAGE", SDL_hid_device_info, usage);
  AT("HID_NEXT", SDL_hid_device_info, next);
  printf("\n// A way that a screen can work, as `SDL_DisplayMode`.\nexport flat type DisplayMode = {\n");
  FIELD(SDL_DisplayMode, displayID, "u32");
  FIELD(SDL_DisplayMode, format, "u32");
  FIELD(SDL_DisplayMode, w, "i32");
  FIELD(SDL_DisplayMode, h, "i32");
  FIELD(SDL_DisplayMode, pixel_density, "f32");
  FIELD(SDL_DisplayMode, refresh_rate, "f32");
  FIELD(SDL_DisplayMode, refresh_rate_numerator, "i32");
  FIELD(SDL_DisplayMode, refresh_rate_denominator, "i32");
  FIELD(SDL_DisplayMode, internal, "u64");
  printf("}\n");
  return at == sizeof(SDL_DisplayMode) ? 0 : 1;
}
