import sys,re
sys.path.insert(0,'/tmp/w/c168')
from mv import *
C=R+'compiler/'
s=open(C+'driver.vl').read()
def r(a,b,n=1):
    global s
    assert s.count(a)==n,(s.count(a),a[:80]); s=s.replace(a,b)
def cut(start,end):
    global s
    i=s.index(start); j=s.index(end,i); t=s[i:j]; s=s[:i]+s[j:]; return t
# 1. the interface
i=s.index('// What checks a program in place of this pipeline'); j=s.index('// A parsed module: its `Program`')
s=s[:i]+'''// A core: what checks a program, and compiles it with `emit`, shaped for `-O` where `optimized`. The driver
// loads the program and says what was found. An editor `asks` more of a checked program.
export type Core = {
  // 0 = ok; 1 = lex/parse error; 2 = type error; 3 = emit error.
  build: (emit: boolean, optimized: boolean, asks: boolean) => i32,
  // What the file it compiled last has at its host's side.
  boundary: () => Boundary | null,
  // The text of a message as the user reads it.
  said: (text: string) => string,
  // The root of the last checked program's tree where its one file is `src` and the tree is as it was
  // parsed, or -1.
  treeAgain: (src: string) => i32,
  // Decides the redundant annotations that wait to be asked for.
  redundant: () => void,
  // What the linter found in module `key` where the types answered `sites`, if a build knows it.
  lintHad: (key: string, sites: string) => LintRow[] | null,
  // Notes it.
  lintKeep: (key: string, sites: string, rows: LintRow[]) => void,
  // What is known of the text `src` of module `key`, or null.
  outline: (key: string, src: string) => Outline | null,
  stdExports: () => string,
  after: AfterCore,
}
// What a core says once it stopped, for a report about the compiler or the file it wrote.
export type AfterCore = {
  // The innermost declaration being compiled, or -1.
  place: () => i32,
  // The token that the refusal to write a file is about, or -1.
  refusedAt: () => i32,
  // The row of the body at byte `off` of the file, or -1; then of row `i` its kind (`emitFnSpanKindOf`),
  // its token and its name.
  body: (off: i32) => i32,
  bodyKind: (i: i32) => i32,
  bodyTok: (i: i32) => i32,
  bodyName: (i: i32) => string,
  // The source's type behind the file's heap type `idx`, or "".
  typeLabel: (idx: i32) => string,
  // The root of the last program checked for an editor, or -1.
  root: () => i32,
  // What the function whose name is there does, or "".
  effects: (line: i32, col: i32) => string,
  // The same for every function of the entry, or with `touched` what each touches.
  effectsText: (touched: boolean) => string,
}
let chosen: Core | null = null
export function setCore(c: Core) { chosen = c }
// The host's entry sets one before the first program.
function core(): Core { return chosen ?? __trap__() }

// What the file that the last compile wrote has at its host's side.
export function builtBoundary(): Boundary { return core().boundary() ?? __trap__() }

'''+s[j:]
# 2. entries
i=s.index('// 0 = ok; 1 = lex/parse error; 2 = type error; 3 = emit error. A module the emitter'); j=s.index('function compileSrcOnce(): i32 {')
s=s[:i]+'''// 0 = ok; 1 = lex/parse error; 2 = type error; 3 = emit error.
export function compileSrc(): i32 { return buildBy(true, false) }

function buildBy(emit: boolean, asks: boolean): i32 {
  plusLinksClear()
  buildReset()
  return core().build(emit, optShape, asks)
}

'''+s[j:]
r('''function compileSrcOnce(): i32 {
  plusLinksClear()
  symSetEnabled(0)
  pipelineReset()
  // Module mode (H3): a non-empty module table runs the multi-file pipeline
  // (order/validate → parse-merge → rename/rewrite → check/emit). With an EMPTY
  // table (every existing consumer) the single-source path below is untouched.
  if otherBuild != null { return otherBuild.build(true, optShape, false) }
''','''// `shaped`: for the optimizer.
function compileSrcOnce(shaped: boolean): i32 {
  plusLinksClear()
  symSetEnabled(0)
  pipelineReset()
  // Module mode (H3): a non-empty module table runs the multi-file pipeline
  // (order/validate → parse-merge → rename/rewrite → check/emit). With an EMPTY
  // table the single-source path below runs.
''')
i=s.index('function compileSrcOnce('); j=s.index('\n}\n',i)
b=s[i:j].replace('modCompileNear(1)','modCompileNear(1, shaped)').replace('return compileSrcOnce()','return compileSrcOnce(shaped)').replace('emitProgram(root, optShape)','emitProgram(root, shaped)')
s=s[:i]+b+s[j:]
r('''export function checkSrc(): i32 {
  widthsReset()
  return checkSrcOnce()
}''','export function checkSrc(): i32 { return buildBy(false, false) }\n')
r('''  if otherBuild != null {
    const rc = otherBuild.build(false, false, false)
    plusLinksBank()
    return rc
  }
''','')
r('''  if otherBuild != null {
    const rc = otherBuild.build(false, false, true)
    plusLinksBank()
    return rc
  }
''','')
r('''  widthsReset()
  const rc = checkSrcSymOnce()
''','  const rc = buildBy(false, true)\n')
s=s.replace('modCompileNear(0)','modCompileNear(0, false)')
r('function modCompileNear(emit: i32): i32 {','function modCompileNear(emit: i32, shaped: boolean): i32 {')
r('modCompile(emit)\n','modCompile(emit, shaped)\n',2)
r('function modCompile(emit: i32): i32 {','function modCompile(emit: i32, shaped: boolean): i32 {')
r('emitProgram(merged, optShape)','emitProgram(merged, shaped)')
# 3. resets
i=s.index('// The reset prelude of a compile or check entry'); j=s.index('// Whether the program just checked is compiled again')
s=s[:i]+'''// What a check or compile empties before it starts, whichever core runs it.
export function buildReset() {
  checkDropped = false
  mendRaised = []
  parseStateReset()
  binderReset()
  paramDefaultTablesReset()
  ropeReset(W)
  emitErr = ""
  globalStmts = []
  nodePruneReset()
  E.diags = []
  findingsReset()
  pinHintDrop("expParam")
}

// `buildReset`, and the checker and the tables of the emitter that a check reads. The caller states
// the `symSetEnabled` mode and whether `entryTreeBank` follows.
function pipelineReset(): i32 {
  buildReset()
  sidKeyedTablesReset()
  checkStateReset()
  // The elaboration at the end of check reads it, before the emit passes refill it.
  elabValueSlotReset()
  // A check-time instance key reads the set facts the elaboration carries (`elabSetRepCanon`),
  // which are the last program's until this one's elaboration is prepared.
  elabJoinDemandsReset()
  elabKeyInputsReset()
  // The decision fills its tables only where it runs, so the last program's are released here.
  fnrepDecidedReset()
  lvValuesReset()
  vrIndexReset()
  monoColsReset()
  initChecker()
  return 0
}

'''+s[j:]
r('  parseTablesReset()\n  sidKeyedTablesReset()\n','  parseTablesReset()\n')
r('// Parse-side state every entry that re-parses clears first. `NeverCalls` and the sid-keyed\n// tables are per-parse;','// Parse-side state every entry that re-parses clears first. `NeverCalls` is\n// per-parse;')
for f in ('function lintSrcRun(): i32 {\n','function formatText(src: string): i32 {\n'): r(f+'  symSetEnabled(0)\n',f)
r('''    return lgCodes.length
  }
  symSetEnabled(0)
''','''    return lgCodes.length
  }
''')
# 4. sites
i=s.index('// Fold the checker\'s rows of `table` into `banks`'); j=s.index('// Hand the lint module `m`\'s banked links')
s=s[:i]+'''// An answer of the types to the linter's question of `table`, at token `tok`.
export type PlRow = { table: PlTable, tok: i32, answer: i32 }

// Fold the answers of `rows` to `table` into `banks`, one map per module: a site reads what
// every check of it answered, and 0 where they differ.
function plBankSites(banks: Map<i32, i32>[], table: PlTable, rows: PlRow[]): i32 {
  for x in rows {
    if x.table == table && x.tok >= 0 && x.tok < tokStreamLen() {
      const m = modOfTok(x.tok)
      if m >= 0 && m < banks.length {
        const bank = banks[m]
        const off = tokStart(x.tok)
        const was = bank[off] ?? x.answer
        bank[off] = if was == x.answer { x.answer } else { 0 }
      }
    }
  }
  for x in plSites {
    const tk = if x.table == table { nodeTokOf(x.node) } else { -1 }
    const m = if tk < 0 { -1 } else { modOfTok(tk) }
    if m >= 0 && m < banks.length { banks[m][tokStart(tk)] = x.answer }
  }
  return 0
}

// The checker's answers to the linter's questions.
function siteRows(): PlRow[] {
  const out: PlRow[] = []
  for i in 0 until plusLinkCount() {
    out.push({ table: "plus", tok: plusLinkTokAt(i), answer: plusLinkStrAt(i) })
  }
  for i in 0 until strIdxCount() {
    out.push({ table: "strIdx", tok: strIdxTokAt(i), answer: strIdxStrAt(i) })
  }
  for i in 0 until discLeafCollect() {
    out.push({ table: "scalar", tok: discLeafTokAt(i), answer: discLeafScalarAt(i) })
  }
  return out
}

'''+s[j:]
s=s.replace('  plusLinksBank()\n','  plusLinksBank(siteRows())\n')
r('function plusLinksBank(): i32 {','''// Keeps for the lint what the types of the program just checked answered: `rows`, and what `reportSite`
// noted.
export function plusLinksBank(rows: PlRow[]): i32 {''')
r('function plusLinksClear(): i32 {','export function plusLinksClear(): i32 {')
r('type PlTable =','export type PlTable =')
r("// The checker's site tables `plBankSites` folds.","// What the linter asks the types: `plLinks`, `plStrIdx` and `plScalar`.")
for t in('plus','strIdx','scalar'): s=re.sub(r'(plBankSites\(pl\w+, "'+t+r'")\)',r'\1, rows)',s)
r('// The sites of the other build.','// The answers that `reportSite` noted.')
# plSitesKnown etc
r('''  const build = otherBuild
  if build == null || skims.length == 0 { return }''','''  if skims.length == 0 { return }''')
s=s.replace('  if banked >= 0','  if banked >= 0')
r('entryTreeReplay(vcSource())\n','core().treeAgain(vcSource())\n')
i=s.index('// Message `s` as the user reads it'); j=s.index('\n}\n',i)+4; s=s[:i]+s[j:]
s=s.replace('messageText(','core().said(')
r('''  redunEmptyFinish()
  return redunRows().length''','''  core().redundant()
  return redunRows().length''')
s=s.replace('  redunCount()\n','  redunEmptyFinish()\n')
r('  if otherBuild != null { return otherBuild.stdExports() }\n','')
r('''  const at = emitPlace()
  return trapSiteRender(if at >= 0 { at } else { checkPlace() })
''','''  return trapSiteRender(core().after.place())
''')
open(C+'driver.vl','w').write(s)
