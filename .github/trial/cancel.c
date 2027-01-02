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
#include <errno.h>
#include <fcntl.h>
static double now(void){return clock_gettime_nsec_np(CLOCK_UPTIME_RAW)/1e3;}
static int cmp(const void*a,const void*b){double x=*(double*)a,y=*(double*)b;return x<y?-1:x>y;}
static void show(const char*w,double*t,int n){qsort(t,n,8,cmp);printf("%s: median %.1f us, 99%% %.1f, longest %.1f (%d)\n",w,t[n/2],t[n*99/100],t[n-1],n);}
static long foot(void){task_vm_info_data_t i;mach_msg_type_number_t c=TASK_VM_INFO_COUNT;task_info(mach_task_self(),TASK_VM_INFO,(task_info_t)&i,&c);return i.phys_footprint/1024;}
static int threads(void){thread_act_array_t l;mach_msg_type_number_t n;task_threads(mach_task_self(),&l,&n);for(unsigned i=0;i<n;i++)mach_port_deallocate(mach_task_self(),l[i]);vm_deallocate(mach_task_self(),(vm_address_t)l,n*sizeof*l);return n;}

typedef struct { _Atomic long stop, began, held, crossings, where; void(*call)(void); } Line;
// job(line, stack): runs on a stack register of its own (x28), SP stays the system's. It ends only by `landing`.
// The crossing calls C, then asks for `stop`. Code from `crossing_asked` on may be moved again.
extern long job(Line*, void*);
extern char job_from[], job_till[], landing[], crossing_in[], crossing_asked[];
__asm__(".text\n.p2align 4\n.globl _job\n.globl _job_from\n.globl _job_till\n.globl _landing\n.globl _crossing_in\n.globl _crossing_asked\n.alt_entry _job_from\n.alt_entry _job_till\n.alt_entry _landing\n.alt_entry _crossing_in\n.alt_entry _crossing_asked\n"
"_job:\n sub sp,sp,#176\n stp x19,x20,[sp]\n stp x21,x22,[sp,#16]\n stp x23,x24,[sp,#32]\n stp x25,x26,[sp,#48]\n stp x27,x28,[sp,#64]\n stp x29,x30,[sp,#80]\n stp d8,d9,[sp,#96]\n stp d10,d11,[sp,#112]\n stp d12,d13,[sp,#128]\n stp d14,d15,[sp,#144]\n"
" mov x19,x0\n mov x28,x1\n mov x9,#1\n str x0,[sp,#160]\n stlr x9,[x19]\n add x9,x19,#8\n mov x10,#1\n str xzr,[x19]\n stlr x10,[x9]\n"
"_job_from:\n1: mov x20,#3000\n2: str x20,[x28,#-8]!\n ldr x21,[x28],#8\n add x22,x22,x21\n subs x20,x20,#1\n b.ne 2b\n"
" ldr x9,[x19,#40]\n cbz x9,1b\n bl _crossing_in\n b 1b\n"
"_crossing_in:\n sub sp,sp,#32\n str x30,[sp]\n blr x9\n ldr x30,[sp]\n add sp,sp,#32\n"
" ldr x10,[x19,#24]\n add x10,x10,#1\n str x10,[x19,#24]\n ldar x10,[x19]\n cbz x10,_crossing_asked\n b _landing\n"
"_crossing_asked:\n ret\n_job_till:\n"
"_landing:\n ldp x19,x20,[sp]\n ldp x21,x22,[sp,#16]\n ldp x23,x24,[sp,#32]\n ldp x25,x26,[sp,#48]\n ldp x27,x28,[sp,#64]\n ldp x29,x30,[sp,#80]\n ldp d8,d9,[sp,#96]\n ldp d10,d11,[sp,#112]\n ldp d12,d13,[sp,#128]\n ldp d14,d15,[sp,#144]\n mov x0,#7\n add sp,sp,#176\n ret\n");
static int inside(unsigned long pc){
  return (pc>=(unsigned long)job_from&&pc<(unsigned long)crossing_in)||(pc>=(unsigned long)crossing_asked&&pc<(unsigned long)job_till);}
static int lastError;
// 1: moved; 0: it is in C and will ask; below 0: refused
static int end(Line*l,thread_act_t t){
  atomic_store(&l->stop,1);
  kern_return_t k=thread_suspend(t); if(k){lastError=k;return -1;}
  arm_thread_state64_t s; mach_msg_type_number_t n=ARM_THREAD_STATE64_COUNT;
  k=thread_get_state(t,ARM_THREAD_STATE64,(thread_state_t)&s,&n);
  int r=0;
  if(k)r=-2; else if(inside((unsigned long)arm_thread_state64_get_pc(s))){
    arm_thread_state64_set_pc_fptr(s,(void*)landing);
    k=thread_set_state(t,ARM_THREAD_STATE64,(thread_state_t)&s,ARM_THREAD_STATE64_COUNT); r=k?-3:1; }
  if(k)lastError=k;
  kern_return_t q=thread_resume(t); if(q){lastError=q;return -4;}
  return r;}
typedef struct { Line*l; void*stack; long out; double ended; } Arg;
static void*run(void*p){Arg*a=p;char*s=mmap(0,1<<20,3,MAP_PRIVATE|MAP_ANON,-1,0);a->out=job(a->l,s+(1<<20));munmap(s,1<<20);a->ended=now();return 0;}
static void cheap(void){getpid();}
static void wr(void){static int fd=-1;if(fd<0){int p=open("/dev/null",1);fd=p;}write(fd,"x",1);}
static void maps(void){void*p=mmap(0,65536,3,MAP_PRIVATE|MAP_ANON,-1,0);*(char*)p=1;munmap(p,65536);}
static void allocs(void){void*p=malloc(5000);*(volatile char*)p=1;free(p);}
static void sleeps(void){struct timespec t={0,300000};nanosleep(&t,0);}
static int cancels(const char*name,void(*c)(void),int n){
  double*call=malloc(8*n),*all=malloc(8*n);int moved=0,asked=0,bad=0,hung=0;long f0=foot();
  for(int i=0;i<n;i++){Line l;memset(&l,0,sizeof l);l.call=c;Arg a={&l,0,0,0};pthread_t t;
    int e=pthread_create(&t,0,run,&a);if(e){printf("create %d\n",e);return 1;}
    while(!atomic_load(&l.began)){} usleep(rand()%200);
    double t0=now();int r=end(&l,pthread_mach_thread_np(t));call[i]=now()-t0;
    if(r==1)moved++;else if(r==0)asked++;else{bad++; if(bad<4)printf("  refused %d, error %d %s\n",r,lastError,mach_error_string(lastError)); if(!c){hung++;break;}}
    pthread_join(t,0);all[i]=a.ended-t0;if(a.out!=7)printf("  wrong end\n");}
  if(hung){printf("%s: can't end it\n",name);return 1;}
  printf("%s: moved %d, asked %d, refused %d; memory %+ld KB; threads left %d\n",name,moved,asked,bad,foot()-f0,threads());
  show("  the call",call,n);show("  until its end",all,n);free(call);free(all);return 0;}

// ── starting, waking, waiting ──
static semaphore_t sa,sb;static _Atomic double woke;static _Atomic int quit,state;static pthread_mutex_t mu=PTHREAD_MUTEX_INITIALIZER;static pthread_cond_t cv=PTHREAD_COND_INITIALIZER;
static void*first(void*p){*(double*)p=now();return 0;}
static void*bySem(void*p){for(;;){semaphore_wait(sa);woke=now();if(quit)return 0;semaphore_signal(sb);}}
static void*byCond(void*p){for(;;){pthread_mutex_lock(&mu);while(!state)pthread_cond_wait(&cv,&mu);state=0;pthread_mutex_unlock(&mu);woke=now();if(quit)return 0;semaphore_signal(sb);}}
static int kq;static void*byUser(void*p){for(;;){semaphore_wait(sa);if(quit)return 0;usleep(300);struct kevent e;EV_SET(&e,1,EVFILT_USER,0,NOTE_TRIGGER,0,0);woke=now();kevent(kq,&e,1,0,0,0);}}
static void*qos(void*p){int e=pthread_set_qos_class_self_np(QOS_CLASS_UTILITY,0);qos_class_t q;int r;pthread_get_qos_class_np(pthread_self(),&q,&r);printf("utility: %d, now 0x%x\n",e,q);return 0;}
static _Atomic long work[2];static void*burn(void*p){long i=(long)p;if(i)pthread_set_qos_class_self_np(QOS_CLASS_UTILITY,0);while(!quit)work[i]++;return 0;}
int main(void){setvbuf(stdout,0,_IONBF,0);int n=500;double*t=malloc(8*n);pthread_t h;
  printf("cores %ld, main qos 0x%x\n",sysconf(_SC_NPROCESSORS_ONLN),qos_class_self());
  for(int i=0;i<n;i++){double at,t0=now();pthread_create(&h,0,first,&at);pthread_join(h,0);t[i]=at-t0;}show("pthread_create to first code",t,n);
  cancels("pure code",0,1000);cancels("getpid",cheap,1000);cancels("write",wr,1000);cancels("mmap",maps,1000);cancels("malloc",allocs,1000);cancels("nanosleep",sleeps,300);
  semaphore_create(mach_task_self(),&sa,SYNC_POLICY_FIFO,0);semaphore_create(mach_task_self(),&sb,SYNC_POLICY_FIFO,0);
  pthread_create(&h,0,bySem,0);double*c=malloc(8*n);
  for(int i=0;i<n;i++){usleep(200);double t0=now();semaphore_signal(sa);c[i]=now()-t0;semaphore_wait(sb);t[i]=woke-t0;}show("semaphore wake",t,n);show("  its call",c,n);quit=1;semaphore_signal(sa);pthread_join(h,0);quit=0;
  pthread_create(&h,0,byCond,0);
  for(int i=0;i<n;i++){usleep(200);double t0=now();pthread_mutex_lock(&mu);state=1;pthread_cond_signal(&cv);pthread_mutex_unlock(&mu);semaphore_wait(sb);t[i]=woke-t0;}show("condition wake",t,n);quit=1;pthread_mutex_lock(&mu);state=1;pthread_cond_signal(&cv);pthread_mutex_unlock(&mu);pthread_join(h,0);quit=0;
  kq=kqueue();struct kevent e;EV_SET(&e,1,EVFILT_USER,EV_ADD|EV_CLEAR,0,0,0);kevent(kq,&e,1,0,0,0);pthread_create(&h,0,byUser,0);
  for(int i=0;i<n;i++){semaphore_signal(sa);int r=kevent(kq,0,0,&e,1,0);t[i]=now()-woke;if(r!=1)printf("kevent %d\n",r);}show("kqueue by EVFILT_USER",t,n);quit=1;semaphore_signal(sa);pthread_join(h,0);quit=0;
  pthread_create(&h,0,qos,0);pthread_join(h,0);
  pthread_t b[16];int k=2*sysconf(_SC_NPROCESSORS_ONLN);for(long i=0;i<k;i++)pthread_create(&b[i],0,burn,(void*)(i&1));usleep(500000);quit=1;for(int i=0;i<k;i++)pthread_join(b[i],0);
  printf("share of a busy machine, usual : utility = %ld : %ld\n",work[0],work[1]);
  return 0;}
