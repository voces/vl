// How long programs take to start and end: the same file, a new file each time, in place (SETEXEC), and with its file removed.
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <fcntl.h>
#include <signal.h>
#include <time.h>
#include <sys/wait.h>
#include <mach-o/dyld.h>
#include <libproc.h>
#include <sys/sysctl.h>
extern char **environ;
static double ms(void){return clock_gettime_nsec_np(CLOCK_UPTIME_RAW)/1e6;}
static char *b; static long n;
static void put(const char*p){int f=open(p,O_CREAT|O_TRUNC|O_WRONLY,0755);write(f,b,n);close(f);}
static int cmp(const void*x,const void*y){double a=*(double*)x-*(double*)y;return a<0?-1:a>0;}
static void say(const char*w,double*t,int k){double first=t[0];qsort(t,k,8,cmp);printf("%-28s first %.1f median %.1f worst %.1f ms\n",w,first,t[k/2],t[k-1]);}
static int run(const char*p){pid_t c;char*a[]={"p",0};int s;posix_spawn_file_actions_t f;posix_spawn_file_actions_init(&f);posix_spawn_file_actions_addopen(&f,1,"/dev/null",O_WRONLY,0);int r=posix_spawn(&c,p,&f,0,a,environ);if(r){printf("spawn: %s\n",strerror(r));return r;}waitpid(c,&s,0);return s;}
int main(int c,char**v){
  setvbuf(stdout,0,_IONBF,0);
  FILE*f=fopen(v[1],"rb");fseek(f,0,2);n=ftell(f);rewind(f);b=malloc(n);fread(b,1,n,f);
  double t[40];char p[99];int i,s;
  put("same");for(i=0;i<40;i++){double a=ms();run("./same");t[i]=ms()-a;}say("same file",t,40);
  for(i=0;i<40;i++){sprintf(p,"./new%d",i);double a=ms();put(p);b[n-1]^=0;run(p);t[i]=ms()-a;}say("new file, same bytes",t,40);
  for(i=0;i<20;i++){sprintf(p,"./new%d",i);double a=ms();put(p);s=run(p);t[i]=ms()-a;}printf("status %d ",s);say("written again in place",t,20);
  for(i=0;i<20;i++){sprintf(p,"./ren%d",i);put("tmp");rename("tmp","./one");double a=ms();s=run("./one");t[i]=ms()-a;}printf("status %d ",s);say("replaced by rename",t,20);
  for(i=0;i<20;i++){sprintf(p,"./ex%d",i);put(p);double a=ms();pid_t k=fork();if(!k){int o=open("/dev/null",O_WRONLY);dup2(o,1);posix_spawnattr_t q;posix_spawnattr_init(&q);posix_spawnattr_setflags(&q,POSIX_SPAWN_SETEXEC);char*g[]={"p",0};posix_spawn(0,p,0,&q,g,environ);_exit(99);}waitpid(k,&s,0);t[i]=ms()-a;}
  printf("status %d ",s);say("in place (SETEXEC)",t,20);
  // Its file goes while it runs.
  put("long");pid_t k;char*g[]={"p",0};posix_spawnattr_t q;posix_spawnattr_init(&q);posix_spawnattr_setflags(&q,POSIX_SPAWN_START_SUSPENDED);
  int r=posix_spawn(&k,"./long",0,&q,g,environ);unlink("long");kill(k,SIGCONT);waitpid(k,&s,0);printf("removed before it begins: spawn %d status %d\n",r,s);
  char me[4096];int z=proc_pidpath(getpid(),me,4096);printf("own path %d %s\n",z>0,z>0?"found":"none");
  printf("processors %ld (%d)\n",sysconf(_SC_NPROCESSORS_ONLN),_SC_NPROCESSORS_ONLN);
  return 0;}
