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
"1: mov x9,#1\n stlr x9,[x25]\n"
"2: mov x20,#40\n3: str x20,[x28]\n add x28,x28,#4,lsl #12\n cmp x28,x27\n b.lo 4f\n mov x28,x26\n4: subs x20,x20,#1\n b.ne 3b\n"
" mov x20,#2000\n5: subs x20,x20,#1\n b.ne 5b\n"
" b 1b\n"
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

static semaphore_t ask;enum{MANY=8};
typedef struct{Line l;Arg a;pthread_t t;_Atomic int want;double at,gone;}Place;static Place pl[MANY];static _Atomic int over,moved;
static void*ender(void*p){pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE,0);for(;;){semaphore_wait(ask);if(over)return 0;
  for(int i=0;i<MANY;i++)if(pl[i].want==1){moved+=end(&pl[i].l)==1;pl[i].want=2;}
  for(int i=0;i<MANY;i++)if(pl[i].want==2){pthread_join(pl[i].t,0);mach_port_deallocate(mach_task_self(),pl[i].l.own);pl[i].gone=now();pl[i].want=0;}}}
static void cancels(const char*name,int many,int n){
  double*call=malloc(8*n*many),*job_=malloc(8*n*many),*place=malloc(8*n*many);int c=0,wrong=0;moved=aborted=strange=suspended=0;over=0;pthread_t e;long f0=foot();
  semaphore_create(mach_task_self(),&ask,SYNC_POLICY_FIFO,0);pthread_create(&e,0,ender,0);
  for(int r=0;r<n;r++){for(int i=0;i<many;i++){memset(&pl[i],0,sizeof pl[i]);pl[i].a=(Arg){&pl[i].l,0,0,1};pthread_create(&pl[i].t,0,run,&pl[i].a);}
    for(int i=0;i<many;i++)while(!atomic_load(&pl[i].l.began))usleep(50);usleep(rand()%700);
    for(int i=0;i<many;i++){double t0=pl[i].at=now();atomic_store(&pl[i].l.stop,1);pl[i].want=1;semaphore_signal(ask);call[c+i]=now()-t0;}
    for(int i=0;i<many;i++){double t0=now();while(pl[i].want){usleep(50);if(now()-t0>5e6){printf("%s: never ends\n",name);_exit(1);}}
      job_[c+i]=pl[i].a.ended-pl[i].at;place[c+i]=pl[i].gone-pl[i].at;if(pl[i].a.out!=7)wrong++;}c+=many;}
  over=1;semaphore_signal(ask);pthread_join(e,0);
  printf("%s: moved %d of %d, wrong %d, aborted calls %d, strange %d; memory %+ld KB; threads %d\n",name,moved,c,wrong,aborted,strange,foot()-f0,threads());
  show("  the call",call,c);show("  until the job is over",job_,c);show("  until its place is free",place,c);}
int main(void){setvbuf(stdout,0,_IONBF,0);int cores=sysconf(_SC_NPROCESSORS_ONLN);pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE,0);printf("cores %d; class 0x%x\n",cores,qos_class_self());
  cancels("idle, one",1,1000);cancels("idle, 8 at once",8,100);
  pthread_t b[32];for(int i=0;i<2*cores;i++)pthread_create(&b[i],0,burn,0);
  cancels("busy, one",1,200);cancels("busy, 8 at once",8,40);quit=1;for(int i=0;i<2*cores;i++)pthread_join(b[i],0);return 0;}
