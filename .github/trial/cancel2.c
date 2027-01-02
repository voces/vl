// Ends a thread in the middle of its own code without a signal: suspend it, look where it is, move it, resume it.
#include <mach/mach.h>
#include <mach/mach_time.h>
#include <pthread.h>
#include <pthread/qos.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/event.h>
#include <sys/mman.h>
#include <time.h>
#include <unistd.h>
#include <signal.h>
#include <sys/time.h>
#include <dlfcn.h>
#include <pthread/qos.h>
#include <errno.h>
#include <fcntl.h>
static double now(void){return clock_gettime_nsec_np(CLOCK_UPTIME_RAW)/1e3;}
static int cmp(const void*a,const void*b){double x=*(double*)a,y=*(double*)b;return x<y?-1:x>y;}
static void show(const char*w,double*t,int n){qsort(t,n,8,cmp);printf("%s: median %.1f us, 99%% %.1f, longest %.1f (%d)\n",w,t[n/2],t[n*99/100],t[n-1],n);}
static long foot(void){task_vm_info_data_t i;mach_msg_type_number_t c=TASK_VM_INFO_COUNT;task_info(mach_task_self(),TASK_VM_INFO,(task_info_t)&i,&c);return i.phys_footprint/1024;}
static int threads(void){thread_act_array_t l;mach_msg_type_number_t n;task_threads(mach_task_self(),&l,&n);for(unsigned i=0;i<n;i++)mach_port_deallocate(mach_task_self(),l[i]);vm_deallocate(mach_task_self(),(vm_address_t)l,n*sizeof*l);return n;}


// The words of a line: stop (LOST), may (MAY), two counts that must be the same unless a part that is held back was cut, began.
typedef struct { _Atomic long stop, may, a, b, began; thread_act_t own; } Line;
// job(line, memory, bytes): writes to new pages all the time; now and then a part with MAY at 0. It ends only by `landing`.
extern long job(Line*, void*, long);
extern char job_from[], job_till[], landing[];
__asm__(".text\n.p2align 4\n.globl _job\n.globl _job_from\n.globl _job_till\n.globl _landing\n.alt_entry _job_from\n.alt_entry _job_till\n.alt_entry _landing\n"
"_job:\n sub sp,sp,#176\n stp x19,x20,[sp]\n stp x21,x22,[sp,#16]\n stp x23,x24,[sp,#32]\n stp x25,x26,[sp,#48]\n stp x27,x28,[sp,#64]\n stp x29,x30,[sp,#80]\n stp d8,d9,[sp,#96]\n stp d10,d11,[sp,#112]\n stp d12,d13,[sp,#128]\n stp d14,d15,[sp,#144]\n"
" mov x19,x0\n mov x28,x1\n add x27,x1,x2\n mov x26,x1\n add x25,x19,#8\n mov x9,#1\n add x10,x19,#32\n stlr x9,[x10]\n"
"_job_from:\n"
"1: mov x9,#1\n stlr x9,[x25]\n ldar x9,[x19]\n cbz x9,2f\n b _landing\n"
"2: mov x20,#40\n3: str x20,[x28]\n add x28,x28,#4,lsl #12\n cmp x28,x27\n b.lo 4f\n mov x28,x26\n4: subs x20,x20,#1\n b.ne 3b\n"
" mov x20,#2000\n5: subs x20,x20,#1\n b.ne 5b\n"
" stlr xzr,[x25]\n ldr x9,[x19,#16]\n add x9,x9,#1\n str x9,[x19,#16]\n mov x20,#1000\n6: subs x20,x20,#1\n b.ne 6b\n ldr x9,[x19,#24]\n add x9,x9,#1\n str x9,[x19,#24]\n b 1b\n"
"_job_till:\n"
"_landing:\n stlr xzr,[x25]\n ldp x19,x20,[sp]\n ldp x21,x22,[sp,#16]\n ldp x23,x24,[sp,#32]\n ldp x25,x26,[sp,#48]\n ldp x27,x28,[sp,#64]\n ldp x29,x30,[sp,#80]\n ldp d8,d9,[sp,#96]\n ldp d10,d11,[sp,#112]\n ldp d12,d13,[sp,#128]\n ldp d14,d15,[sp,#144]\n mov x0,#7\n add sp,sp,#176\n ret\n");
static int aborted,strange,suspended;
static int end(Line*l){
  atomic_store(&l->stop,1); thread_act_t t=l->own; kern_return_t k;
  while((k=thread_suspend(t))==KERN_ABORTED)aborted++;
  if(k){suspended++;return -1;}
  arm_thread_state64_t s; mach_msg_type_number_t n; int r=0;
  do{n=ARM_THREAD_STATE64_COUNT;k=thread_get_state(t,ARM_THREAD_STATE64,(thread_state_t)&s,&n);if(k==KERN_ABORTED)aborted++;}while(k==KERN_ABORTED);
  unsigned long pc=k?0:(unsigned long)arm_thread_state64_get_pc(s);
  if(!k&&atomic_load(&l->may)&&pc>=(unsigned long)job_from&&pc<(unsigned long)job_till){
    arm_thread_state64_set_pc_fptr(s,(void*)landing);
    while((k=thread_set_state(t,ARM_THREAD_STATE64,(thread_state_t)&s,ARM_THREAD_STATE64_COUNT))==KERN_ABORTED)aborted++; r=1;}
  if(k&&k!=KERN_TERMINATED&&k!=MACH_SEND_INVALID_DEST&&k!=KERN_INVALID_ARGUMENT){strange++;printf("  strange %d %s\n",k,mach_error_string(k));}
  while(thread_resume(t)==KERN_ABORTED)aborted++;
  return r;}
typedef struct { Line*l; long out; double ended; int low; } Arg;
enum{SIZE=64<<20};
static void*run(void*p){Arg*a=p;if(a->low)pthread_set_qos_class_self_np(QOS_CLASS_UTILITY,0);a->l->own=mach_thread_self();
  char*s=mmap(0,SIZE,3,MAP_PRIVATE|MAP_ANON|MAP_NORESERVE,-1,0);a->out=job(a->l,s,SIZE);a->ended=now();munmap(s,SIZE);return 0;}
static _Atomic int quit;
static void*burn(void*p){pthread_set_qos_class_self_np(QOS_CLASS_USER_INITIATED,0);volatile long x=0;while(!quit)x++;return 0;}
static volatile int alarms;static void onAlarm(int s){alarms++;}
static semaphore_t ask;static Line*_Atomic asked;
static void*ender(void*p){pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE,0);for(;;){semaphore_wait(ask);Line*l=asked;if(!l)return 0;end(l);asked=0;}}
// how: 0 as it is, 1 with an override of the worker's class, 2 by a thread for it
static void cancels(const char*name,int low,int how,int n){
  double*call=malloc(8*n),*all=malloc(8*n);int cut=0,wrong=0,moved=0;aborted=strange=suspended=0;long f0=foot();pthread_t e;
  if(how==2){semaphore_create(mach_task_self(),&ask,SYNC_POLICY_FIFO,0);pthread_create(&e,0,ender,0);}
  for(int i=0;i<n;i++){Line l;memset(&l,0,sizeof l);Arg a={&l,0,0,low};pthread_t t;if(pthread_create(&t,0,run,&a)){puts("no thread");return;}
    while(!atomic_load(&l.began))usleep(50);usleep(rand()%700);
    pthread_override_t o=0;double t0=now();
    if(how==1)o=pthread_override_qos_class_start_np(t,QOS_CLASS_USER_INTERACTIVE,0);
    if(how==2){asked=&l;semaphore_signal(ask);call[i]=now()-t0;while(asked)usleep(20);}else{moved+=end(&l)==1;call[i]=now()-t0;}
    if(o)pthread_override_qos_class_end_np(o);
    pthread_join(t,0);mach_port_deallocate(mach_task_self(),l.own);all[i]=a.ended-t0;if(a.out!=7)wrong++;long d=l.a-l.b;if(d)cut++;}
  if(how==2){asked=0;semaphore_signal(ask);pthread_join(e,0);}
  printf("%s: moved %d of %d, cut while held %d, wrong %d, aborted calls %d, strange %d, gone before %d; memory %+ld KB; threads %d\n",name,moved,n,cut,wrong,aborted,strange,suspended,foot()-f0,threads());
  show("  the call",call,n);show("  until its end",all,n);free(call);free(all);}

// ── waking several that wait ──
static _Atomic long word,asleep;static semaphore_t sems[16],one;static _Atomic int here;static int K,way;
static int(*osWait)(void*,uint64_t,size_t,uint32_t);static int(*osWake)(void*,size_t,uint32_t);
static pthread_mutex_t mu=PTHREAD_MUTEX_INITIALIZER;static pthread_cond_t cv=PTHREAD_COND_INITIALIZER;
static void*waits(void*p){long i=(long)p,seen=0;pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE,0);for(;;){
    if(way==2){pthread_mutex_lock(&mu);while(word==seen)pthread_cond_wait(&cv,&mu);pthread_mutex_unlock(&mu);}
    else while(word==seen){if(way==3)osWait((void*)&word,seen,8,0);else semaphore_wait(sems[i]);}
    seen=word;if(way==1&&i+1<K)semaphore_signal(sems[i+1]);here++;if(seen<0)return 0;}}
static void wakes(const char*name,int w){way=w;word=0;pthread_t t[16];int n=400;double*c=malloc(8*n),*a=malloc(8*n);
  for(long i=0;i<K;i++)pthread_create(&t[i],0,waits,(void*)i);
  for(int r=0;r<=n;r++){usleep(400);here=0;double t0=now();long v=r==n?-1:r+1;
    if(w==2){pthread_mutex_lock(&mu);word=v;pthread_cond_broadcast(&cv);pthread_mutex_unlock(&mu);}else{word=v;if(w==0)for(int i=0;i<K;i++)semaphore_signal(sems[i]);if(w==1)semaphore_signal(sems[0]);if(w==3)osWake((void*)&word,8,0);}
    double t1=now();while(here<K){}if(r<n){c[r]=t1-t0;a[r]=now()-t0;}}
  for(int i=0;i<K;i++)pthread_join(t[i],0);printf("wake %d, %s\n",K,name);show("  the call",c,n);show("  until all run",a,n);}
int main(void){setvbuf(stdout,0,_IONBF,0);int cores=sysconf(_SC_NPROCESSORS_ONLN);
  printf("cores %d; main to user-interactive: %d, now 0x%x\n",cores,pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE,0),qos_class_self());
  cancels("idle machine, utility",1,0,1000);
  // as vl does it: no signal reaches the others
  sigset_t all,old;sigfillset(&all);pthread_sigmask(SIG_BLOCK,&all,&old);
  struct sigaction sa={.sa_handler=onAlarm,.sa_flags=SA_RESTART};sigaction(SIGALRM,&sa,0);
  pthread_t b[32];
  {sigset_t m;sigemptyset(&m);sigaddset(&m,SIGALRM);struct itimerval it={{0,150},{0,150}};setitimer(ITIMER_REAL,&it,0);
   // threads start with it blocked: let it through only around `end`
   int n=1000,wrong=0;aborted=strange=0;double*call=malloc(8*n);for(int i=0;i<n;i++){Line l;memset(&l,0,sizeof l);Arg a={&l,0,0,1};pthread_t t;pthread_create(&t,0,run,&a);while(!atomic_load(&l.began))usleep(50);
     pthread_sigmask(SIG_UNBLOCK,&m,0);usleep(rand()%300);double t0=now();end(&l);call[i]=now()-t0;pthread_join(t,0);pthread_sigmask(SIG_BLOCK,&m,0);mach_port_deallocate(mach_task_self(),l.own);if(a.out!=7||l.a!=l.b)wrong++;}
   struct itimerval no={{0,0},{0,0}};setitimer(ITIMER_REAL,&no,0);printf("while signals come (%d): wrong %d, aborted calls %d, strange %d\n",alarms,wrong,aborted,strange);show("  the call",call,n);}
  for(int i=0;i<2*cores;i++)pthread_create(&b[i],0,burn,0);
  cancels("busy machine, utility",1,0,200);cancels("busy machine, utility, overridden",1,1,200);cancels("busy machine, utility, by a thread for it",1,2,200);
  quit=1;for(int i=0;i<2*cores;i++)pthread_join(b[i],0);
  K=cores-1;for(int i=0;i<16;i++)semaphore_create(mach_task_self(),&sems[i],SYNC_POLICY_FIFO,0);
  wakes("a semaphore each",0);for(int i=0;i<16;i++)semaphore_create(mach_task_self(),&sems[i],SYNC_POLICY_FIFO,0);
  wakes("one wakes the next",1);wakes("condition",2);
  osWait=dlsym(RTLD_DEFAULT,"os_sync_wait_on_address");osWake=dlsym(RTLD_DEFAULT,"os_sync_wake_by_address_all");if(osWait&&osWake)wakes("os_sync",3);
  return 0;}
