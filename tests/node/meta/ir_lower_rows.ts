// The IR lowering takes a value's layout from legacy's plan readers. Every reader that chooses a
// row is called only inside an `lwRow*` accessor, which checks the row against the value it lays
// out (`valtypeFits`'s relation). Every name the lowering imports from an `emit_*` module is
// classified here, so a new import is either routed through an accessor or says what it decides.
import { readFileSync } from "node:fs";
import { test } from "node:test";
const FILES = ["compiler/ir_lower.vl", "compiler/ir_lower_ref.vl"];

// `row`: chooses a row a value is built or read at, called only inside an `lwRow*` function.
// `unchecked: <why>`: chooses a row whose value has no comparand at the call. Any other entry
// names what the import decides, which no row check applies to.
const TABLE: Record<string, string> = {
  // Rows checked by an accessor.
  structIndexOfExpr: "row",
  structIndexOfTy: "row",
  optChainStructIdxOf: "row",
  memObjVariantIndex: "row",
  nulVariantIdxOfExpr: "row",
  structIndexOfObjCtx: "row",
  objLitBuildVariantRow: "row",
  ifRefJoinOf: "row",
  spreadPlanOf: "row",
  refListSlotOfExpr: "row",
  pushPlanOf: "row",
  idxStorePlanOf: "row",
  recCopyRowAt: "row",
  arrLitRefShortSlot: "row",
  arrLitRefLongSlot: "row",
  arrLitVariantSlot: "row",

  // A row reader whose value has no IR operand to compare: listed, and counted in the PR.
  letCellSlot: "unchecked: the slot a global's cell is declared at, which declares a temp's local for that global's read; the read is that cell's own value",
  mapShapeAt: "unchecked: the map shape whose value row a `?.` over a map read takes; the receiver is that read's own result",

  // An inner value, not a destination's.
  fnEnvIdxOf: "the env struct a closure's captures are built in, held in the closure's own env field",
  fnTableSlot: "the table slot, and so the id, a closure of a function stores",
  markFnAddrTaken: "records a function as address-taken, so the element section lists its slot",

  // A cast target: `ref.cast` validates against any receiver in its hierarchy, so a wrong row
  // traps and never invalidates the module.
  memNarrowVariantIndex: "the variant a narrowed box read casts to",
  narrowedBoxVariantPlain: "the variant a box read unboxes (casts) to",

  // The comparand: a rep's own valtype, which the check reads.
  repOfTy: "a type's rep descriptor, the destination's declared valtype",
  repNodeOfTy: "a type's rep tree node",
  repNodeAt: "a rep's tree node",
  repPackedRow: "a storage width's packed row, read off its rep node",
  nodeIsBoxShaped: "whether a rep's tree node is the union box",
  holeBoxLeads: "whether a box plan arm's head is a tag written ahead of its value",
  repTyOf: "a rep's type",
  paramStructIdxOf: "the row a function's declared parameter is held at, the call relation's comparand",
  cloRetValSlot: "the row a function's declared result is held at, the call relation's comparand",
  fnReturnsClosure: "whether a function returns a function value, which no row check compares",
  fnSigIsClosure: "whether a function's result is its closure signature's, which no row check compares",
  fRetKind: "the kind each function's declared result is held at",
  fRetColsRead: "whether legacy read each function's result columns off its built result",
  fRetVoid: "whether each function's result is void",
  fnValUsed: "whether the program uses function values",
  gMapDeletes: "whether the program deletes from or clears a map, so its maps carry entry sequences",
  ia64Ty: "the i64 array type a map's entry sequences are held in",
  helpListCopyFn: "the block copy helper of a list rep's own wrapper and backing (`listRepHeaps`), which a copy loop's prologue calls",
  mapShapeOfTyPeeled: "the map shape a map rep's own type declares, its local's valtype",
  slotRowTyOf: "the record type a struct row stores, for the builder's slot reads",
  variantHeap: "the heap type of a variant row the caller already chose",
  sTy: "the string header heap type, one fixed row",
  sBackTy: "the string backing array type, one fixed row",

  // A field within a row the caller already chose.
  sFieldIndex: "a field's index within a chosen struct row",
  sFieldFlatRow: "a field's flat row within a chosen struct row",
  sFieldTypeAt: "a field's wasm type code within a chosen struct row",
  fieldRowStorageKind: "a flat field row's storage kind",
  variantFieldStorageKind: "a field's storage kind within a chosen variant",
  variantFieldTypeAt: "a field's wasm type code within a chosen variant",
  uFieldStorageSlot: "a variant field's storage slot argument",
  structFieldPlain: "a plain struct read's field index",
  structFieldAt: "a stored field's index",
  variantFieldPlain: "a bare variant read's field index",
  nulVariantFieldPlain: "a narrowed `V | null` read's field index",
  narrowedFieldPlain: "a narrowed box read's variant field index",
  narrowedVariantRepIs: "whether a variant's record is a given rep",

  // An arm, a kind or a flag.
  atomEqPlanOf: "the arm an atom compare takes",
  isArmOf: "the rung an `is` test takes",
  isPreArmOf: "the pre-arm an `is` test takes",
  isRecvStageRep: "the rep an `is` receiver is staged at, an IR rep",
  listIsArmTag: "the box tag an `is` over lists tests",
  litIsArmOf: "the arm a literal `is` takes",
  litIsMemberTexts: "a literal `is`'s member texts",
  numIsPlanOf: "the arm a numeric `is` takes",
  njMembersOfTy: "the members a numeric box of a type dispatches its conversion on",
  tagIsArmOf: "the box-tag arm an `is` takes",
  memRecvOwesNonNull: "whether a field read recovers its receiver non-null",
  memberBoxReadAt: "whether a member read is delivered as its field's box",
  eqOperandRecovers: "whether a compare's operand is recovered non-null",
  coalNulRefArmOf: "the block a `??` over a nullable ref takes",
  coalValBoxArm: "the boxed-operand arm of a `??`",
  nullRetPlanOf: "which null a function's fall-through returns",
  coalArmOf: "the arm a `??` takes",
  coalResultKindOf: "a `??`'s atom kind",
  coalesceNulStrStaysNullable: "whether a `??` over strings stays nullable",
  coalesceDefaultNullable: "a `??`'s nullability",
  nulTestArmOf: "the arm a null test takes",
  ifJoinPlanOf: "whether a join is a union box (its arm)",
  noRefJoin: "the join of no reference, a constant",
  spreadWrapIdx: "the wrapper heap of a list kind and row the spread plan already chose",
  spreadBackIdx: "the backing heap of a list kind and row the spread plan already chose",
  ifLinkYieldsNull: "whether an `if` link's join is nullable",
  coerceKindAt: "the coercion kind at a delivery",
  readOwesNonNullRecover: "whether a read recovers its value non-null",
  exprNullableRefNiche: "whether an expression is a nullable ref niche",
  exprNullableRefArray: "whether an expression is a nullable ref list",
  exprMap: "whether an expression is a string-keyed map",
  nulLitAtomTexts: "a `K | null` niche's member texts",
  readNarrowedBoxToNull: "whether a read is pinned to null out of a box",
  optChainStagesRecv: "whether a `?.` chain stages its base",
  coalLhsStashes: "whether a `??`'s left operand is stashed",
  globalIsNonConst: "whether a global's cell is declared nullable and set by the start function",
  globalCellKind: "the kind of a global's cell",
  forInElemKind: "a `for` variable's element kind",
  forInStringSrc: "whether a `for` iterates a string",
  forInU8Src: "whether a `for` iterates a byte list",
  forInLoopAt: "the loop plan of a `for` node",
  scalarListElemKind: "a scalar list's element kind",
  mapRecvScalarBoxKindIn: "a map receiver's scalar box kind",
  mapRecvScalarKindInst: "a map receiver's scalar kind in an instance",
  mapRecvTyIn: "a map receiver's type",
  lmForUnionArms: "the map arms of a `for` over a union of maps",
  armSiteRecv: "the receiver of an arm-site read",
  printPlanPinNull: "whether the print plan reads a null-pinned box",
  memberCallYieldsValue: "whether a member call yields a value",
  callSpillsFcpArg: "whether a `fromCodePoints` argument spills",
  exprPopBits: "a `.pop`'s kind bits",
  rlRowsMinted: "whether any ref-list row is interned",
  quoteLex: "a literal member's re-quoted lexeme",
  unwrapParen: "an expression under its parentheses",
  cpsToUtf8: "a string literal's bytes",
  decodeStr: "a string literal's code points, escapes decoded",
  strToCps: "a string literal's raw code points",

  // A local slot, a capture or a name.
  armIdxSlot: "the local an arm-site read is held in",
  irOnceRefSlot: "the local a once-evaluated ref is held in",
  irOnceRefSlotAt: "the local a once-evaluated ref is held in, under a holder tag of its own",
  irOnceSlot: "the local a once-evaluated value is held in, at its given valtype",
  irOnceSlotAt: "the local a once-evaluated value is held in, per holder",
  sharedFieldRecvSlot: "the local the shared-field receiver is stashed in",
  mfCallbackLocal: "the local a map/filter callback is held in",
  identityArmSlot: "the local an identity compare's operand is held in",
  isRecvStashHolds: "whether a local is a staged `is` receiver's stash",
  isRecvStashSlot: "the local a staged `is` receiver is stashed in",
  objOrderStashSlot: "the local an object literal's field is stashed in, typed as its field",
  unionLitIsStashSlot: "the local a literal `is` receiver is stashed in",
  widenTmpSlot: "the local a widening is staged in",
  forInPairSlotOf: "the locals a `for` loop record is held in",
  declaredSlotOfDecl: "the frame slot of a declaration",
  declaredIndexAt: "the wasm local of a declared position",
  localIndexOf: "the wasm local a name denotes",
  scopeBind: "binds a name to a frame slot",
  scopeUnbind: "drops a name's binding",
  captureNamesOf: "a lifted function's captured names",
  capCellTargetOf: "the function a cell capture belongs to",
  globalIndexOfSid: "the wasm global of a symbol",
  fnStmtsPosOf: "a function's position in the statement table",

  // State the lowering saves and restores around a legacy helper.
  luOvEnter: "pushes a node type override",
  luOvLeave: "drops node type overrides",
  storageReadEnter: "marks a read at its storage",
  storageReadLeave: "restores the storage-read mark",
  memberBoxReadEnter: "marks a member read as its field's box",
  memberBoxReadLeave: "restores the member box mark",
  elabSpreadNote: "links a spread's nested literals",
  bankSpanRow: "banks one body-span row",
  bankedRowsDrop: "drops banked span rows",

  // Tables and globals, read at an index or a row the caller chose.
  sHeapIdx: "the heap type of each struct row",
  rlWrapIdx: "the wrapper heap of each ref-list slot",
  uBoxIdx: "the union box heap type",
  uBoxNewEnd: "the union box constructor's end",
  uDeclared: "whether the union box is declared",
  uFieldCount: "each variant's field count",
  uVarRow: "each variant's struct row",
  uVarTyIx: "each variant's type",
  unionSinkBase: "the union sink's base local",
  cloCellIdx: "the closure cell heap type",
  cloStructIdx: "the closure struct heap type",
  gCellIdx: "the global cell heap type",
  localIsRef: "each local's reference kind",
  localStructIdx: "each local's struct row",
  liKinds: "each list literal's kind, by emission order",
  listIdxScratchBase: "the list index scratch's base local",
  fbEagerScratch: "the eager scratch local",
  strScr: "the string scratch frame's base local, which an accumulator append's lengths and backing use",
  fbFrameParams: "the frame's parameter count",
  callRefDepth: "the call_ref nesting depth",
  ctrlDepth: "the control nesting depth",
  emitSoftFail: "whether a failure refuses the claim softly; cleared to make a compiler fault hard",
  loopBrkDepth: "the loop break depth",
  loopBrkLabel: "the loop break label",
  loopContDepth: "the loop continue depth",
  loopContLabel: "the loop continue label",
  dfeCallee: "the direct callee table",
  emitFnSpanEnd: "each body span's end",
  emitFnSpanKind: "each body span's kind",
  emitFnSpanNode: "each body span's node",
  emitFnSpanStart: "each body span's start",
  emitRootIx: "the program's root node",
  emitSoftMsg: "the soft refusal a legacy helper recorded",
  fnIdx: "a user function's wasm index",
  fnStmts: "the function statement table",
  fnUses: "each function's use count",
  gConstExprEmit: "whether a constant expression is being written",
  gHelpF64Rem: "the f64 remainder helper's index",
  gTestClaimRefusal: "the claim refusal a test injects",
  gIrShadow: "whether the host collects the shadow rows, which turns the `row fit` census on",
  globalStmts: "the top-level statement table",
  isRecvStagedIx: "the staged `is` receiver's node",
  isRecvStagedNonNull: "whether the staged `is` receiver is non-null",
  isRecvStagedSlot: "the staged `is` receiver's local",
  strCatTail: "a string chain's join, writing one exact-fit string from its parts",
  strSiteCatTail: "an append site's join, writing into the site's buffer",
  strPartsPop: "a string chain's parts popped into their slots, its integer parts rendered",
  strPartField: "one part's backing, start or length, from its slot or view",
  strPartCopy: "one part copied into a backing at an offset",
};

const NOT_CHECKED = new Set(["emit_bytes"]);

function importsOf(src: string): Set<string> {
  const out = new Set<string>();
  for (const m of src.matchAll(/import \{([^}]*)\} from "\.\/([a-z_0-9]+)"/g)) {
    if (!m[2].startsWith("emit_") || NOT_CHECKED.has(m[2])) continue;
    for (const n of m[1].split(/[,\s]+/)) {
      if (n && !/^[A-Z]/.test(n)) out.add(n);
    }
  }
  return out;
}

// Each call of `name(` with the top-level function it sits in.
function callersOf(src: string, name: string): string[] {
  const out: string[] = [];
  let fn = "";
  const call = new RegExp(`(^|[^A-Za-z0-9_.])${name}\\(`);
  for (const line of src.split("\n")) {
    const h = line.match(/^(?:export )?function ([A-Za-z0-9_]+)/);
    if (h) fn = h[1];
    if (/^\s*\/\//.test(line)) continue;
    if (call.test(line) && !line.match(new RegExp(`^(?:export )?function ${name}\\b`))) {
      out.push(fn);
    }
  }
  return out;
}

test("every emit_* import the IR lowering takes is classified", async () => {
  const seen = new Set<string>();
  for (const f of FILES) {
    for (const n of importsOf(await readFileSync(f, "utf8"))) {
      seen.add(n);
      if (!(n in TABLE)) {
        throw new Error(
          `${f} imports \`${n}\`, which tests/node/meta/ir_lower_rows.ts does not classify: want "row" (and an lwRow* accessor) or what it decides`,
        );
      }
    }
  }
  for (const n of Object.keys(TABLE)) {
    if (!seen.has(n)) {
      throw new Error(`tests/node/meta/ir_lower_rows.ts classifies \`${n}\`, which no lowering file imports: delete its line`);
    }
  }
});

test("a row reader is called only inside an lwRow* accessor", async () => {
  for (const f of FILES) {
    const src = await readFileSync(f, "utf8");
    const imp = importsOf(src);
    for (const [n, why] of Object.entries(TABLE)) {
      if (why !== "row" || !imp.has(n)) continue;
      for (const fn of callersOf(src, n)) {
        if (!fn.startsWith("lwRow")) {
          throw new Error(`${f}: \`${fn}\` calls row reader \`${n}\` outside an lwRow* accessor: want a call through one, got a raw read`);
        }
      }
    }
  }
});
