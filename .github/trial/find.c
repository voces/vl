// Where `dlopen` looks for a library from a program that is signed ad hoc, as vl's are.
#include <dlfcn.h>
#include <stdio.h>
#include <sys/resource.h>
int main(int n, char **v) {
  struct rlimit r; getrlimit(RLIMIT_STACK, &r); printf("stack %llu\n", (unsigned long long)r.rlim_cur);
  for (int i = 1; i < n; i++) { void *h = dlopen(v[i], RTLD_NOW); printf("%s: %s\n", v[i], h ? "yes" : dlerror()); }
}
