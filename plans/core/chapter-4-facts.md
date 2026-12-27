# New core, chapter 4: narrowing (what the design needs)

From C112, 2026-12-24. Read-only study on step 19 of the throwaway version; nothing in the repo changed. Reviewed by the design study, `chapter-4-study-review.md`: all eight rules stand, rule 3 in the form below. Tools, both generators and the changed copy of step 19: `tools/c112/`.

## Answer

- **The design holds.** No fault needs it to change. Step 19 let 271 of 2,634 new wrong programs through; most came from one missing check (rule 4). With the rules below in a copy, none gets through.
- **No planted narrowing mistake is accepted:** 0 of 1,825, and 0 of 1,911 where a write or call had ended the fact.
- **Chapter 1 already answers most of it.** It needs one small change, in `putInto` (rule 3).
- **Eight rules** for chapters 3 and 4 follow. Four write down what the design meant, and four are new.
- **A JSON value tested at a record type** was open and is settled: the new core drops it (part 5).

## 1. What I ran

"Before" is step 19 as frozen, "after" is the copy with the rules. For the repo tests, "before" leaves out step 19's extra-layout experiment (a made-up field on every record), as the copy does: it caused the endless loops, 330 of the 340 crashes and traps below.

| Set | Programs | Before | After |
|---|---:|---|---|
| A tested value handed on, then written through its other name (`leak.vl`), wrong ones | 2,634 | 247 run, 24 trap | 0 accepted |
| The same, valid twins | 2,634 | 2,013 right, 281 refused, 340 crash or trap | 2,501 right, 133 refused |
| What ends a fact (`facts.vl`), wrong ones | 9,000 | 648 trap | 0 accepted |
| The same with a write that fits, valid | 8,250 | 2,562 run | 2,451 run, the rest refused |
| C103's planted mistakes, wrong ones | 15,000 | see below | see below |
| C103's valid twins | 15,000 | 14,730 run, none with another output than today | the same |
| Guard, then test (C99's `jg`, `jh`) | 6,696 | 3,799 as today | the same |
| Reviewers' programs of C103, D20891 to D20925, `narrowing/` | 1,022 | 473 as today | 531 as today |
| Repo tests that use `is`, `match` or `null` | 10,653 | 7,571 run right | 7,580 run right, none lost; 4 more of the wrong ones refused |

Not built in step 19, so not counted: 312 programs of the guard and reviewers' sets that print or convert a JSON list, and `readonly` maps and sets (100 of the valid twins).

**The 15,000 planted mistakes by kind.** "Pairs" are those whose valid twin runs; "accepted" is out of all pairs of the kind.

| Kind | Pairs | Accepted | Whose fault |
|---|---:|---:|---|
| `narrow`, `ended`, `wide` | 5,510 | 0 | |
| `elem` | 1,873 | 4 | throwaway: a `Set` of literals |
| `match` | 1,855 | 10 | throwaway: `match` on a map read, traps in the valid twin too |
| `arity` | 1,827 | 160 | throwaway: a named argument given twice, a rest function used as a value |
| `early` | 1,853 | 78 | start order inside a body: C113 builds it |
| `mixed` | 1,812 | 1,299 | chapter 1 answers it: `join` gives one type and `deliver` refuses the arm as "stored" (T4.10) |

The error stands on the planted line in 6,051 of the 13,244 refusals. The others point at a literal or a call that takes part. That is chapter 6's work.

**Valid programs still refused** (none is a rule of the design): records `C | S` of one shape merged in a list literal, about 70; a `let x = null` filled in a loop and read as `x!` in a function, about 60; printing or indexing a value in an arm no value reaches, 222 (chapter 1 delivers `never` anywhere); an empty map built in a helper for a typed place. 18 `value` programs of the grid read a map in a closure that is stored, so refusing them is right.

**Wrong output** in the reviewers' programs: three tests of lists. `("x" | null)[]` tested as `string[]` answers no. Chapter 1's `tests` says it may pass. The other two test an open empty list (T6.1). The five other outputs that differ from today are known faults of today's, right in the core. The guard programs differ in 220: 197 are part 5, and in the 23 others the core is right (part 6).

## 2. The rules

**1. A proof stays with the place, at one door.** Every place that can hold a value is given the type the value is *stored* at. That is an argument, a return, a field, an element, an un-annotated variable, a type parameter, and an arm of a join that has a declared type. What a test proved goes no further, and a place that needs the proof is refused.
```vl
if p is D { const x = { q: p }          // x.q is an E
            const k: D[] = [x.q] }      // refused
```
N1.2, N5.1. Step 19 asked this at nine places and missed the others. Chapter 1 has it: `slotType` for the type of a place, `deliver` for the refusal ("proved"). **The walk may not give a variable or a type parameter a type in any other way.** Valid programs gain from it too: `const e2: E = if c { p } else { e }` was refused.

**2. A proof has two halves.** Which member of a union a value is can never change for that value. What is inside it can. So a closure that escapes, or a value handed on, keeps "not null, an `E`" and loses "its `m` is 1, 2 or 3". `slotType` does this for each member. Step 19 dropped both halves. N5.3.

**3. A proof that `deliver` lets pass is remembered.** Chapter 1 lets a tested value go to a place where its own union, or another arm of the join, names that type, and answers `guarded`. Nothing then sees the write that breaks it.
```vl
const r: S = if x is S { x } else { d }   // x: C | S, holding a C
c.m = 7                                   // breaks r; `brokenBy` answers "no fault"
```
**A change in `putInto` closes it** (about 10 lines, `tools/c112/review/rule3-narrower.diff`). For a guarded delivery, each member of the value is remembered (`kept`) unless some member of the destination takes that member's own type without a guard. Checked deliveries stay as they are. Such a member is safe, since whatever is written through the value's own type still fits the place:
```vl
if x is I { const y: I | A = x      // x: A = { m: 1 | null }, I = { m: i32 }
            x.m = null }            // fine: y may hold an A
```
Remembering every guarded delivery would stop this. The study asked chapter 1 80,000 random questions: as merged, 24 harmful writes pass; with the change none does, and 130 harmless ones are stopped (207 if every guarded delivery is remembered). All 90 tests of chapter 1 pass. Until logs are walked, the walk refuses a guarded delivery of a tested value, as today's compiler does. N2.2, T4.5. **Chapter 3 records:** nothing new.

**A write to another object of the same type is refused too.** Once a tested `C | S` has gone into an `S`, every `c.m = 7` on a `C` is stopped in that module and in those that import it, also on a `C` nobody tested. The reason is that the log records types and places, not objects: from a write through a `C` alone, nothing says it isn't the object that was tested. It still refuses less than refusing the delivery itself, as today's compiler does. The message has to name both places, the delivery and the write.

**4. Only a value that fits is given room.** Where a value goes into a container of written records, the container may learn a new layout only from a value that `deliver` accepted. Step 19 learned it from a refused one, and then accepted it: this was the cause of nearly all of the 271. `putInto` must come after `deliver`, and only for a delivery that isn't refused. (T4.5; chapter 1's `putInto` doesn't look at a refusal today.)

**5. A function declared in a block takes the facts of the place it stands at,** like a lambda bound there. A call that doesn't find them takes them away, also a call that stands before the declaration. N5.3. **Chapter 4 records:** the facts at the declaration, for functions only called by name.

**6. A push is a write to an element once something may have shortened the list.**
```vl
if l[0] != null { l.pop()
  l.push(null)
  print(l[0] + 1) }     // refused
```
A fact about an element carries a mark "not shortened since". `pop` and `clear` remove the mark, a join keeps it only if every path does, and a push ends the element facts without it, unless what it pushes fits. A `pop` alone or a push alone ends nothing. N5.1. **Chapter 3 records:** "shortens a list" in what a function does, beside "adds to a list". Functions of `std:array` are walked like any other and end in `pop`, `push` and writes to elements. A list operation with an instruction of its own (a bulk remove, say) has to state itself that it shortens.

**7. A write says how its receiver stores the field.** Step 19 ended every fact about a field of that name. A write reaches a place only if one object can be both: the field's slot in the receiver's type and in the type of the place's owner have the same `slotType`. So `p.v = "x"` on a `{ v: string }` keeps what is known of an `{ v: i32 | null }`. N5.1. **Chapter 3 records:** the receiver's type with each write, which `brokenBy` needs anyway. C113's summaries (`chapter-5-start-order.md`, part 1) also say *which object* is changed; that goes further, see part 4.

**8. A write makes a fact at the type the value is stored at,** and only for the members it can be. N4.1. Step 19 used the proved type and trapped on a map of `C | S`.

Rules 1, 2, 5 and 8 are what the design meant, now written down. Rules 3, 4, 6 and 7 are new. In the throwaway all eight are about 50 changed lines.

## 3. The facts, on one page

**A fact** is a place, and what is proved of the value there. A place is a variable, then fields, literal list indexes and map keys. An index that isn't a literal is no place.

**It starts**
- at a test (`is`, a compare with `null` or a literal, a `match` arm, a guard function), for the paths where the test held; also for the owner, where a field tells the members apart;
- at a write, with the type of the value written, at its stored type (rule 8).

It is read with the place: a part of a proved value is a proved part. It doesn't travel with the value (rule 1).

**It joins.** After a construct with several paths, a place is known as the union of what each path that comes out knows, and not at all if one path knows nothing. A path that always leaves counts at the place it leaves to: `break` at the end of the loop or block, `continue` at the next round. **What a call or a write ended is part of the path, so a `break` carries it.** (Today's compiler forgets it; part 6.)

**A loop** starts with the facts that stand before it and at the end of every round. The body is walked until that set stops shrinking. It only shrinks, so this ends.

**A write ends a fact** when it can reach the place and what it writes doesn't fit what is known. It reaches
- the variable itself, by name;
- a step of the path, if the field name is the same and one object can be both owners (rule 7);
- the inside of a value of which only the content was proved, at any depth, by the same question.

A write of the whole owner ends all facts below it. A push is no write to an element, except by rule 6.

**A call ends** what the writes of the function it runs can end, one by one, by the same rule. What a function writes belongs to the function *at these argument types* and holds the type written. It includes what it calls. Its own fresh variables don't count. A call of a function value counts as every function that may stand there: the known set, or for a written function type, every function of the module and its imports put into a slot of that type. In a module that exports anything, and for a type an import also takes functions at, such a call counts as a call of anything at all: an importer can put a function into an exported list or record, and this module can't see it (`tools/c119/review/edits/stored/`). A method, an operator, a getter and the `toString` of an interpolation are calls like any other, found by the receiver's type.

**A fact about a variable** that no function assigns ends only at an assignment in the same body.

**A closure keeps**
- if it is only ever called by its name, every fact at the place it stands (rule 5), as long as each call finds the fact standing;
- otherwise only facts about variables that nothing assigns, or assigns only what fits, and of those only the half that can't change (rule 2).

A closure that calls such a function by name asks the question again with its own facts, so wrapping it doesn't help it escape.

**A type never comes from a fact.** What a function returns, a variable's type, a list's element type and a type parameter are stored types. Only then can one round's facts depend on the round before without a type that rises and falls.

## 4. Today's gaps (`effects.md`, "Status")

| Gap today | Here |
|---|---|
| A loop variable; a value read back out of a literal or through a method; a type parameter's place; an open list's first element; a null test after `is` | **Answered, rule 1.** Each has a program in the grid, and all are refused |
| A delivered list's second answer by its live element key | **Answered, rule 1.** There is one type per place and one door |
| `?.` has an unknown callee, so it ends every fact about a path | **Answered.** It is a call of the method found, on one path; the join does the rest. Harmless ones keep the fact, harmful ones are refused |
| A fact about a module `let` in a top-level statement outlives a write through a method or an operator | **Answered.** All 3,000 top-level sets are refused |
| A built-in operator counts as every user operator of its symbol | **Answered.** An operator is known by its operands' types |
| A `.` call with no recorded declaration, on an un-annotated or type-parameter receiver; a body not yet checked | **Answered.** A body is walked at its argument types, so the receiver's type is known |
| One summary for all instances; an overload ends what any overload writes | **Answered.** Summaries belong to the instance |
| A function handed to a built-in method is known only in some forms; two resolvers of function values | **Answered.** A function value is a set of known functions, and built-ins are ordinary functions |
| A function's own declaration counts as a use of every binding of its name | **Answered.** Names are resolved in scope |
| Some initializers without effect are refused; a stored value counts as from elsewhere | **C113's page**, part 2 |
| Not listed there: another object with the same field | **Still open, but safe.** `q.v = null` ends a fact about `o.v` when both are the same type, also where `q` was made here and never handed on. Today keeps 313 such facts of my 9,000 that these rules end. C113's summaries say which object is changed. They would have to be worked out inside the rounds. That is sound if each instance keeps what earlier rounds recorded and adds to it, and if an object of unknown origin counts as any object until its origin is known. Not tried; a write seen only while types were half known would then still end a fact |
| Not listed there: a whole part replaced by one that fits, `o.q = { f: 2 }` | **Still open, but safe.** The fact about `o.q.f` ends and has to be tested again. Today does the same inside functions, and keeps some of them at a module's top level |

## 5. JSON tested at a record type

`Json`-shaped unions, `type J = … | J[] | { [string]: J }`. Today `j is { port: i32 }` is true for a *map* with a key `port`, even if it holds the `f64` 8080.0, and the arm reads a converted copy. 1,928 lines do this (`check_json_shape.vl`, `json_walk.vl`). The spec has no rule for it: N2.2 mentions JSON only in a Status line. Chapter 1 and step 19 answer "never" for a map tested as a record. 197 of my guard programs and about 9 repo tests depend on it.

**Settled (Robert, 2026-12-24): the new core drops it.** A map is never a record. `fromJson<T>` and a `get` that takes a path (`get("srv", "hosts", 1, "name")`) are added to std:json before the switch.

## 6. Two faults of today's compiler found on the way

Filed by C114 as D21000 (the first) and D21001. Programs in `tools/c112/programs/`.
- **`today-call-before-break.vl`** traps: a call that sets `o.f = null` before a `break` is forgotten after the loop. 167 of the 9,000 wrong programs of the grid are accepted today for this reason.
- **`today-same-test-twice.vl`** prints `false`: a second `is (string | f64)[]` on a JSON value the first one narrowed.

## 7. For the tests of chapters 3 and 4

`leak.vl` and `facts.vl` belong beside `tools/core-tests/`. They write the answer with the program and need no model. The shapes that found something: a value read back out of a literal; a join of a tested value with one of the declared narrow type; `pop` and then `push`, in one function or two; a function declared inside the arm; a call before `break`; a union with two records of one shape.

**Not tested:** rule 7 with a nominal type, which step 19 doesn't have. It compared storage, where chapter 1 compares types, so `facts.vl` needs a nominal type once it runs on chapter 1's types.
