import sys; sys.path.insert(0,'/tmp/w/c168')
from mv import *
move(['gImportMemory','gSharedMemPages','gInitialMemPages','gHeapBase'],'emit_state','host_memory',head='''// What the host decides about a build's linear memory (`vl build --import-memory`, `--shared-memory`,
// `--initial-memory`, `--max-memory`, `--heap-base`, `--heap-limit`), and what of the memory's layout
// follows from that alone.

import { wTarget, wU8, wULEB } from "./emit_bytes"''')
move(['gMaxMemPages','gHeapLimit'],'emit_state','host_memory')
move(['setImportMemory','memGiven','setSharedMemory','setMemoryPages','setHeapWindow'],'emit_sections','host_memory')
move(['MemFacts','memFactsOf','IO_WINDOW_BYTES','ioWindowPages','ioWindowAt','heapStart','memMinPages','writeMemLimits','memLimits'],'mem_layout','host_memory',export=('ioWindowPages',))
move(['setEmitNames','setEmitSrcMap','setLowMemoryUnused'],'emit_sections','gen_state')
move(['wrapFloatText','typeNotValueText','rangeNeverRunsMsg','radixLitTooWideMsg','printDomainStr','foreignNameNote','foreignNote'],'check_diag_text','refusal_text',export=('foreignNote',),head='''// Sentences of refusals that need no type: what a refusal says from names, numbers and source text alone.

import { i32ToStr } from "./ast"
import { strListHas } from "./listutil"''')
