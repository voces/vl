#include "yyjson.h"
#include <stdio.h>
#include <string.h>
#include <time.h>
static double now(void){ struct timespec t; clock_gettime(CLOCK_MONOTONIC,&t); return t.tv_sec*1e9+t.tv_nsec; }
int main(void){
  const char *doc = "{\"id\": 42, \"name\": \"alice\", \"score\": 3.5, \"note\": null}";
  size_t len = strlen(doc); int n = 200000; double sum = 0;
  for (int k = 0; k < 3; k++) {
    double t0 = now();
    for (int i = 0; i < n; i++) {
      yyjson_doc *d = yyjson_read(doc, len, 0);
      yyjson_val *r = yyjson_doc_get_root(d);
      yyjson_val *id = yyjson_obj_get(r, "id"), *nm = yyjson_obj_get(r, "name"), *sc = yyjson_obj_get(r, "score"), *nt = yyjson_obj_get(r, "note");
      if (!yyjson_is_int(id) || !yyjson_is_str(nm) || !yyjson_is_num(sc) || !(yyjson_is_null(nt) || yyjson_is_str(nt))) return 1;
      sum += yyjson_get_num(sc) + (double)yyjson_get_int(id) + (double)yyjson_get_len(nm);
      yyjson_doc_free(d);
    }
    printf("%.0f %.0f\n", sum, (now()-t0)/n);
  }
  return 0;
}
