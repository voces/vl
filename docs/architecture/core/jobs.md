# Which functions can run as jobs (`core-jobs`)

[Architecture](../README.md) › [`core`](README.md) › `core-jobs`

**Status:** partial. `std:thread` asks for it. Helpers run jobs in pages, in Node and in native programs on Linux; everywhere else the caller's thread runs all.

A job is a function that may run on another thread, with a copy of its input, and that gives back a copy of its result. So it
may only calculate: its result has to rest on its input alone, or it would depend on when and where the job ran.

**Invariant.** A function that `findingsOf` passes gives one result on any thread, for its input and for a copy of it, and changes
no object that it didn't make.

It is a part of [`core`](README.md): one question is answered in one place, `jobs.vl:findingsOf`. Code that has no rule here is refused.

## How it works

`jobs.vl:findingsOf` takes an instance, which is a function at the types of one call, once the program is walked. A
generic function can so be a job for one caller and none for another. It gives what it finds first of each of four kinds,
since a caller may one day allow one kind and not another. What a function changes, and what tells a copy, is asked only
where nothing else is found: `effects.vl` takes far too long for code such as that of `std:net`, which is refused anyway.

| Kind | What it is |
|---|---|
| `shares` | it reads or writes a module variable that can change, changes its input, or uses raw memory |
| `outside` | it prints, reads a clock, files, random bytes or a variable of the host, or calls an `extern`, or begins a job in the background |
| `form` | a function crosses from one thread to the other, or something has no rule |
| `copy` | it can tell its input from a copy of it, by what a constant holds |

Each finding has the functions that lead to it from the job, by the shortest way, and `jobWords` makes the sentence:
"`moveUnit` can't be a job: it calls `log`, which prints". Where the way ends in functions of std, only the first of
those is named. So that no finding names what std keeps to itself, `background` is told as such and its code isn't asked.

**What runs.** `job_reach.vl:reachedBy` follows the calls from the job. A call through a function type could go to each
function that stands at the type anywhere in the program. A job gets no function, holds no variable around it and reads no
constant with a function that could be written, so what it calls through a type is a function that its own code put there.
Code that puts one at a type has the instance that stands for it there among its calls, and only those are followed.

**What code does.** `deedsOf` goes through the statements of each function that runs. `isKnown` lists the statements that
are allowed, and `doneBy` has an arm for each kind of operation and none for the rest, so a new kind doesn't compile until it
has an answer. Each variable of a module is asked about. A print or a call of the host's that belongs to
a stop of the program is allowed, as the job ends there.

**What is changed.** `effects.vl` tells the objects that a function made from those that it was given, through calls, lists,
closures and maps. It gives the objects that a function changes, and which call leads to each change
(`changeOf`). `findingsOf` hands it the same functions for each call through a type, and sets `Effects.byField`, so that the
fields of a parameter are told apart: a callback that counts in one variable and reads the input by another changes only
the first. A change is told by the field, and the caller finds what is in it, so two fields that hold one list are no gap.
What a function makes and gives back is told apart too, each object by the statement that made it (`Effects.sites`), and so
are the fields, elements, keys and values in it. So a helper may put the input and the job's own lists into one record.

**What tells a copy.** A job gets its input as it is or as a copy, in which
the same records are the same. So `other === me` has one answer for both where both are of the input. `p === ORIGIN` for a
constant has two. `effects.vl` notes each two places whose objects `===` compares (`Effect.meets`), carries them to the callers as it does
changes, and `meetOf` gives the way to one where just one of the two came in by a parameter. An object that the job made
is in none, since it is the same as no other. A look in an identity map compares the key with those of the map, and a `==` of two such
maps compares their keys. A `ref.eq` that only saves work is marked `UNSEEN`; any other counts.

**Constants.** `job_constants.vl:whyNotRead` says whether a job may read a module variable. It goes by the text and the top
level of the module that declares it, so no importer changes the answer for a library:

- It is a `const`. One that holds a number, a text, a boolean or `null` may be read.
- Anything else has to be made by the module itself and be left nowhere else, by itself or in another object
  (`effects.vl:keptAlone`). Where the top level gets functions out of a variable, each call through a type
  may keep what it gets and give what others hold.
- Then either its type lets nobody write it or anything in it, as `readonly i32[]` does (`isSettled`), or nothing exports it and each
  mention of it only reads. A mention reads that leads to a number or a text, is walked by a `for`, gives a name to a part
  that is only read, or hands a part to a function that only reads that parameter. Names are all that is looked at, so
  another variable of the same name counts as the constant. A method is the module's own only where the text shows that no
  other can be meant (`isOwnMethod`): what stands before the dot is a parameter written to be of the type of its `self`.

A record shows what it was made with to code that tests for that type. So a type settles nothing for a constant that holds a
record made at a type with a part to write, also where that part is in a field that the constant's type doesn't name. `keptAlone` gives the types
at which the records of each constant were made.

What a settled constant holds may be in other constants too, in this module or another one: `fixedOf` gives those
constants to `effects.vl`, where sharing what they hold is no fault (`FIXED`). A write of it still is one. The patterns of `std:regex` share their
ranges so.

`READS` has the methods of lists, maps and sets that only read and give elements, keys or numbers. A name that is missing there
refuses a constant and never lets one through.

Five std modules (`isSilent`) keep buffers and tables that nobody outside can tell the state of, and each thread has its
own. A module belongs there as long as no export gives such an object away or an answer that rests on an earlier call.

**Outputs.** The caller of `findingsOf` names the parameters by which a job hands out results while it runs. Such a parameter
is a function that gives nothing back and takes no function. What it is given counts as copied, so the job may change it
afterwards. What the function does is its caller's. One of a written function type is told apart by what runs: the job didn't
make it. Where the type of the parameter says which lambda it is, calls of that lambda are left out (`givenTo`), which
is right as long as the job doesn't make it itself. A function with a name is refused there, since the job could call it by
its name.

**Tasks.** A parameter or a result that holds a `Task` at any depth is refused before its functions are asked about, with a reason
of its own: what ends a task runs on the thread that made it.

**The calls that ask.** `std:thread` asks with `__job__(f)`, for a function that the asking function calls itself. The walk
leaves a stand-in variable for the answer (`code.vl:JOB_FACT`), since what `f` runs is known only when the whole program is
walked. Then `job_calls.vl:jobAnswers` finds the calls outside std that lead there, and from each the function that it hands on:
by the type of the argument, which says which function it is, or, where the argument is a name or a lambda, by what the call
notes there. Where the type doesn't say it, any other argument is refused, as it may be one of several functions. Each fault is told at the program's own call. A
job that asks for jobs itself is judged once its own questions are answered (`settle`).

**Copies that nobody sees.** The caller and the job count on copies. `parallel` leaves one out only where every operation that
the job runs, and every type that its result is read at, gives the same for a value and for its `clone`
(`job_copies.vl`). A clone differs in four ways, which rest on `std/copy.vl:copy`: its objects are others, a record in it has only the
fields that its type names, a list that is read at another type of number is stored at that type, and an object that stands at
two types is one copy for each. The check refuses a job that compares its input
with what it has from elsewhere (`effects.vl:meetOf`). But a job can put an object of the input and one of a constant into a new value, and then a clone of that, or the
caller, can tell whether they are one. So a job gets a copy if it reads a constant that may have an object in common with the input (`sharesWithConstant`), and its result may have
such an object in it (`givesNoPart`) or it clones objects or finds them by identity (`clonesObjects`). Else the types are asked, with the records that the program makes: can a record have more fields than its place names, or a
`readonly` list other numbers (`canBeOther`), and can one object stand at two types
(`hasTwoTypes`)?

- `__job__` is about the input (`readsAlike`). Where both answers are no, nothing can tell. Else each operation of the job is asked (`askedBy`), whether it tells objects or fields apart. It has an arm for
  each kind and none for the rest, and one that is no function of the program counts as telling.
- `__job_keeps__` is about what the job gives (`givesNew`), at the type of the list that it goes to. Each object in it has to be
  made in that call (`effects.vl:givesOwn`), and both answers have to be no.

One compiled function has one answer, for all calls that share it. The answer takes the place of the question: `answer` keeps
the arm of the `if` that runs and drops the rest from the code. That happens before a build looks at it, because how a list
is stored rests on all code that is reached, also on an arm that never runs. Each arm that copies is a function of its own, so
that one that nobody needs isn't reached at all. What is saved for the next build was written before, with the question in it,
and `answer` empties the digest, so generated code is found by the code with its answer.

## Helpers

A call gives the same results, the same stop and the same raw memory on any number of helpers, whichever parts they finish. Only
the size of the memory may differ, which the message of a failed `Buffer` names.

In a page, in Node and in Bun, workers help with a call. `std/thread.vl:sent` and `sentInto` are the caller's side, `serve` is the helper's,
`std/parcel.vl` writes values as bytes and reads them, and `runtime/loader.js:helpersFor` has the workers and the shared bytes. A native program on Linux has threads in place of
workers ([`native-threads`](../native-threads.md)), and `compiler/native/threads.vl` in place of the loader, by the same rules.

**The caller is the plain loop.** It goes through the parts of the loop from the first to the last, and runs each, unless a
helper has finished it. Helpers take parts from the end. So:

- the caller never waits, and a helper that is late, stuck or gone costs nothing but its help;
- a job that stops the program stops it where the plain loop does, with the same reason, since a helper that stopped hasn't
  finished its part, and the caller comes to it;
- nothing is written into a list before the caller is past the last part.

**Bytes in raw memory** stand above all that the program ever had (`std/thread.vl:scratch`), and are wiped before any code of the program
runs. So no `Buffer` holds any of them, `bufferPeak` doesn't count them, and a job that stops leaves nothing behind. Results
that wait for the last part are with the loader (`KEEP`).

**Who may go to a helper** is settled by `canBeSent`, and `__job_sent__(f)` asks. What a helper gets
is what `clone` gives, with the same objects in two places. So a job there may compare objects, look them up by identity, clone them and take a type that holds
itself. What stays is a job with a type that the bytes can't hold (`hasBytes`), such as a function or a map whose keys are records found by what they hold, one that reads a variable
that the helper lacks (`job_makes.vl:isThere`), and one that reads memory or the layout of a record itself.
A call inside a job is the plain loop (`inJobs`), so a job asks the host for nothing. Any job that stays runs on the caller's thread.

**Which objects are one** is in the bytes of `putLinked`. It writes each object once, and from then on its number: `-1` and the first half of the object
where it stands first, and its number in every other place. `__numbers__(x)` gives the tables for that, one per type that may stand in two places. The first half is what it takes to make the
object: of a record all fields but those that may be `null`, and of a list, map or set nothing. The second halves come from a queue once the value
is through. Both sides go through the tables in one order, that of their fields' names, so `records.vl:noCopies` gives each name five digits. So a chain through `null` or a list takes no stack, and an object can hold itself. A list has no table that finds it, so
`std/marks.vl` marks it by its room, for `clone` too. Records that hold each other in a ring by fields that are never `null`, or more than
400 deep by such fields, have no bytes: the sender sees that (`isParcelStuck`), and the job runs on the caller's thread.

Results are always written so. An input is only where `asksWhichAreOne` says so, as that takes about four times as long as the plain bytes: the job may ask
which objects are one, its result may have parts of the input in it (`effects.vl:givesOwn`), or the type of the input holds itself. In the plain bytes of
`putParcel` one object in two places becomes two, which nobody can tell then. A boolean before the input says which bytes they are.

**The entry.** Each job that may be sent has a number, which `__job_entry__(f)` gives, and an export `__vl_job<number>__`
(`host_entries.vl:jobHelpers`) that calls `serve`. A helper is a second instance of the module, and its top level never runs. In its place
`__vl_ready__` (`unit.vl:fileOf`) fills the texts that the code is too long for, and starts the modules that serve jobs (`HELPS`) and those that
`isSilent` names. The top level of such a module reads no variable of a module that isn't started too.

**Constants on a helper.** One that is written into the code as a number or a text is there. So are those of the modules that
`isSilent` names. For any other, `job_makes.vl` looks in the start code of its module for the one top-level statement that sets it, and for the statements before that which
have a part in what it is set to: what writes a local of the start code that they read, and what names one that holds an object. Writes into other variables of modules are not
looked for: `whyNotRead` refuses each one that code could write. A helper makes the constant if those statements
only calculate (`jobs.vl:onlyMakes`) and read only what a helper has. They go into one function per module, `__vl_make<number>__`, and `__vl_ready__` runs these in the order of
the modules. So each helper has its own objects, which are the program's to a job, as it tells no objects apart. A constant that rests on a clock, the host or a `let` is not
there, nor is one that `parallel` makes, which asks the host. A test may let code write into a `readonly` list, map or set that is in a record (see Gaps). So where the program makes a record with such
a field that may hold a list, map or set of the constant, the constant is there only if all that the program does with it is to read it by its name, also in the functions that it is handed to
(`job_makes.vl:isOpened`, `job_constants.vl:isOnlyNamed`). A job that reads one of these stays.

**A type that nothing says**, as in a generic function that nothing calls, has no bytes. Where `std:parcel` chooses by one, the code stops, and reads the
variable `UNTOLD` there (`kinds.vl:toldAt`). A job whose sender reaches that isn't sent. Only `std:parcel` has this rule: the
code that reads and writes bytes is the one that runs for sent jobs alone.

**The shared bytes** hold a few slots, with a head and the input each, and one room per helper for results. All of a head that
both sides use goes through `Atomics`:

1. The caller writes a slot only if nobody reads it, and the number of its call last.
2. A helper counts itself among the readers first, and then goes on only if the number is still that of the call it came for.
3. A part is done when its state says so, which is stored after the bytes.
4. At the end the caller takes the number out. A helper that comes later finds none, and one that is still there keeps the
   slot from being used.
5. Where a helper is ended, or more room is needed, there are new shared bytes for all. The old ones are never written again.

A native program differs in two places. Its shared bytes have room for the largest call from the start, which takes memory only where a call has written, so 5 isn't needed. And
each helper writes down which call it is at, in place of a count in the slot, so one that ends, where a job stopped, takes its mark along and keeps no slot.

**Whether it pays** is timed: each entry runs without helpers first, and from 0.3 ms on with them, and the faster way stays
until its time or the number of items has changed much. Native helpers begin sooner, so there it is 0.1 ms, and a loop under 0.02 ms is timed only now and then.
A native loop may also get helpers on the way: after 1 item, 3, 7 and so on, and after each 32nd part of them at least, it asks whether they shall have the rest (`threads.vl:late`). They do once it has
gone on for 2 ms, or for longer than calls with helpers take, if those are timed. Where it was found faster, they do once it takes three times as long as then, and 2 ms at least. How long such a loop takes alone
isn't known then, and only what is measured counts: the calls with helpers are timed first, and then the plain loop, which may go on for as long as those took. Without the two headers of a page there are no shared bytes, and no helpers.

**Results that go into items** wait as bytes (`sentInto`), also when the loader has the call run without helpers, so that
they leave no objects for the collector. Where the other side has no room for the bytes, it says so, and the caller keeps its objects. A native program runs such a call as the plain loop, which is faster there.

## Jobs in the background

`background` gives a helper one job with a copy of its input, and a `Task` ends with what comes back. The compiler asks the same
questions about the job. **A task ends with the same value, with the same objects in two places, whether or not a helper ran the job.**
`std/thread.vl:given` is the program's side, `serveAlone` the helper's, and `runtime/loader.js:hostJobs` has
the workers, which are others than those of the loops. In a native program they are threads ([`native-threads`](../native-threads.md)).

- **Nothing is shared.** The input and the result go as messages. So a page needs no headers for it, and a job that is
  cancelled ends with its worker. The next one in line gets a new worker.
- **One job each.** The loader keeps the other jobs in line, so a job behind one that is cancelled still runs.
- **The program runs what no helper brings back:** a job that stopped, one whose worker is gone, and a result that has no bytes. The loader
  keeps the input for that. So a job that stops the program does so on the program's own thread, with its reason.
- **A record that is several members of a union** is the same one of them in a copy and in the bytes, since both ask `std/member.vl:isMore`.
- **A result comes as an event** (`hostThings`), which the program takes in a turn (`std/loop.vl:eachTurn`).
- **Without helpers**, and where one brings nothing, the job waits in a line of its own (`std/thread.vl:wait`), and one runs a turn, so that the host gets its time between two.

A worker that doesn't begin, as under a page's policy against workers, sends all jobs to the program's thread from then on.

## Interface

| Question | Answered by | Asked by |
|---|---|---|
| why can't this instance be a job | `compiler/core/jobs.vl:findingsOf`, `compiler/core/jobs.vl:jobWords` | `job_calls.vl`, tests |
| which calls ask for a job | `compiler/core/job_calls.vl:jobAnswers` | `program.vl` |
| does the job need a copy | `compiler/core/job_copies.vl:readsAlike`, `compiler/core/job_copies.vl:givesNew` | `job_calls.vl` |
| may a helper run the job | `compiler/core/job_copies.vl:canBeSent` | `job_calls.vl` |
| has a helper this constant, and what makes it | `compiler/core/job_makes.vl:isThere`, `compiler/core/job_makes.vl:makersOf` | `job_calls.vl` |
| do the bytes of the input say which objects are one | `compiler/core/job_copies.vl:asksWhichAreOne` | `job_calls.vl` |
| which lists has a walk met | `std/marks.vl:placeIn` | `std:copy`, `std:parcel` |
| which member of its union is a record | `std/member.vl:isMore` | `std:copy`, `std:parcel` |
| who runs a job in the background | `runtime/loader.js:hostJobs`, `compiler/native/threads.vl:order` | `std:thread` |
| where is the function of a type declared | `compiler/core/functions.vl:placeOf` | `job_calls.vl`, `jobs.vl`, `program.vl` |
| may a job read this variable | `compiler/core/job_constants.vl:whyNotRead` | `jobs.vl` |
| what runs | `compiler/core/job_reach.vl:reachedBy` | `jobs.vl`, `job_constants.vl` |
| what does it change, which objects does it compare, and what did the module keep to itself | `compiler/core/effects.vl:changeOf`, `compiler/core/effects.vl:meetOf`, `compiler/core/effects.vl:keptAlone` | `jobs.vl`, `job_constants.vl` |

## Prevents

- A list, a closure, a method or a generic function that hides a print, a clock or a write from the check.
- A job whose answer for its input differs from that for a copy.
- An importer that makes a library's function stop being a job.
- A new kind of statement that is let through because nobody thought of it.
- A new kind of operation that can tell a copy from the original, and is run without one.
- A job sent to a helper that can tell its bytes from its input, or whose result shows the difference.

## How it is checked

`tests/vl/core/linked/jobs.vl` has each forbidden act by six ways: at once, through a function, a closure, a method, a
generic function and a list of functions that the job makes. It has the honest jobs beside them, and twenty loops of `bench/`
and of this compiler written as jobs (`tests/vl/support/job_loops.vl`). The cases `tests/cases/std/thread-*.vl` run programs that
would print something else if an input or a result were shared. `tests/node/thread_helpers.ts` compares calls on 0 to 7 helpers that
are late at random, stop or are ended, with a `Buffer` read after each. `tests/node/thread_background.ts` compares jobs in the background with
and without helpers, among them cancelled ones, trees, rings and results that hold one object in two places. `tests/vl/support/job_programs.vl` makes random
jobs and plants one act at a random place in what they run; the check has to find it, and to pass the program without it.

## Gaps

- Nothing tells the author that a job stays on the caller's thread.
- The value of a constant that a helper can't make isn't sent. Which ones a job reads is known only once the program is walked, and the code that
  would write them is part of that walk. The program can pass such a value in the input.
- Each helper makes all constants that any job of the program reads, before its first job.
- A constant made from a `let` is not made on helpers, also where nothing changes the `let` before, nor is one made by `parallel`, or one cut out of a union by a
  test at the top level.
- A constant list, map or set that is exported, put into another value or handed to a function that does more than read is not made on helpers where the program makes a
  record with a `readonly` field of such a type, also where no test meets it or only std makes such a record. `std:regex` does, so a job that calls `regex` stays, and
  a pattern made before can go in the input.
- A function whose types each call chooses can't go to a helper where the call names it, only in a lambda: its argument has the function type that `std:thread`
  writes, which doesn't say which function it is (`compiler/core/job_calls.vl:namedBy`).
- A `new` type made from a union with a record, list, map or set in it has no bytes, so a job with one has no helpers.
- A map or set whose keys are records, lists, maps or sets found by what they hold has no bytes, since a key has to be whole before it goes in.
- A chain of many thousand records stops the program in `clone` where no helper takes the job, and the bytes have no such end through `null` and lists.
- Where memory runs out as a result in the background arrives, the program stops, also if the job itself would have had enough.
- Bun can't end a worker that is in an endless loop of a module. `cancel()` works, but the process doesn't end by itself.
- Nothing checks that the modules of `HELPS` start without other modules' variables. One that read such a list or record would
  find it empty, and not stop.
- A helper reads the whole input, also the fields that the job doesn't look at.
- `vl run` and native programs for macOS have no helpers.
- A call through a wrapper whose parameter has no type is told at the call in the wrapper, and doesn't say which use of the
  wrapper is at fault.
- A job that compares objects, where an object of the input could stand at two types, gets a copy of all of its input.
- A job that gives no value is refused by errors that point into `std:thread`.
- `__job__` stands in the condition of an `if` without an `else`, at the top of a function that asks only one question.
- A function that a job returns is refused, and so is one that holds variables of the function that made it. To judge one, its
  variables would have to count as the job's own, and what the maker kept of them would have to be known.
- The input is one copy of all arguments of a call. What else can tell it from the original rests on how it is copied, such as a record that the
  input holds at two types, and is for whoever copies it to settle.
- A test takes a record with a `readonly` list, map or set in a field for one of a type that may write it. Where a program uses that to write a constant that
  counts as settled, a job that reads the constant passes. It runs on the caller's thread, and finds what the constant holds when it runs, which rests on the host for a write in a later
  event. A job that writes one so itself is refused. To close this, such a test would have to be refused, as one for a list that may be `readonly` is (`tests.vl:tellsViews`).
- A `===` in a function of std counts too, as the one by which `inspect` of `std:debug` finds a record inside itself. It is refused
  for a value that holds both a part of the input and a constant.
- The elements of a list are one to `effects.vl`. A job that puts a part of its input into a list and then writes another
  element through the list is refused.
- A call tells 32 of the objects that it gives apart (`MOST`), and counts the others as one.
- The fields of a parameter are told apart one level deep. A helper that counts in `m.s.at` while `m.s.o` is the input is
  refused.
- A map can't be filled at the top level and then be read. It has to be made by a function.
- A constant that a function of the module gives away is refused, also where no caller writes to it. Its type has to be
  `readonly` at each level.
- A part of a constant may be used by `[]`, `.` and the methods of `READS`. `T[x]?.n`, `T.find(…)`, a method of the element's own and
  a constant list of functions are refused.
- Functions that one job puts at the same type count as one where that type is called. A job that hands its input to one and its
  own list to the other, which writes it, is refused.
- A constant that is only `null` at a type with an object, such as `readonly i32[] | null`, is refused.
- `clone` of `std:copy` marks each list while it copies, in the list, and takes the marks away. The check passes it, which is
  right while all jobs run on one thread. Jobs that read one input in place on several threads can't have it.
- An `IdentityMap` or an `IdentitySet` gives a record, a map or a set a number when it is first a key, and writes it into that
  object. The check doesn't see that, so a job that uses a part of its input as such a key passes. Who runs jobs in place has to
  settle that too.
