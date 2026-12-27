import os, subprocess
from concurrent.futures import ThreadPoolExecutor
os.makedirs('/tmp/ho/k', exist_ok=True)
HEAD = '''type N = new i32
type M = new f64
type P = { a: N, b: i32 }
function n(x: i32): N { return x as N }
'''
CASES = '''const l = [5];;const m: N[] = l;;print(m.length)
const l: N[] = [5];;print(l[0] as i32)
let l = [];;l.push(5);;const m: N[] = l;;print(m.length)
let l = [];;l.push(n(5));;const m: N[] = l;;print(m[0] as i32)
let l = [];;l.push(n(5));;l.push(6);;print(l.length)
let l = [];;l.push(5);;l.push(n(6));;print(l.length)
const p = { a: 5, b: 1 };;const q: P = p;;print(q.b)
const p: P = { a: 5, b: 1 };;print(p.a as i32)
const p = { a: n(5), b: 1 };;const q: P = p;;print(q.a as i32)
const p = { a: n(5), b: 1, c: 3 };;const q: P = p;;print(q.a as i32);;print(p.c)
const ps = [{ a: n(5), b: 1, c: 3 }];;const q: P[] = ps;;print(q[0].a as i32)
const ps = [{ a: 5, b: 1 }];;const q: P[] = ps;;print(q[0].b)
const ps: P[] = [{ a: 5, b: 1, c: 2 }];;print(ps[0].b)
const m = Map<string, N>();;m["a"] = 5;;print(m.length)
const m = Map<string, N>();;const x = 5;;m["a"] = x;;print(m.length)
const m = Map();;m["a"] = 5;;const k: Map<string, N> = m;;print(k.length)
const m = Map();;m["a"] = n(5);;const k: Map<string, N> = m;;print(k.length)
function f(x: N): i32 { return x as i32 };;print(f(5))
function f(x: N): i32 { return x as i32 };;const y = 5;;print(f(y))
function f(x: N[]): i32 { return x.length };;print(f([5, 6]))
function f(x: N[]): i32 { return x.length };;const y = [5, 6];;print(f(y))
function f(x: P): i32 { return x.b };;const y = { a: 1, b: 6 };;print(f(y))
function f(x: P): i32 { return x.b };;print(f({ a: 1, b: 6, c: 7 }))
function f<T>(x: T, y: T): T { return y };;print(f(n(1), 2) as i32)
function f<T>(x: T, y: T): T { return y };;print(f(1, n(2)) as i32)
function f<T>(x: T[], y: T): i32 { x.push(y);;return x.length };;print(f([n(1)], 2))
function f<T>(x: T[], y: T): i32 { x.push(y);;return x.length };;print(f([1], n(2)))
const x = if 1 < 2 { n(5) } else { 6 };;print(x as i32)
const l = [n(5), 6];;print(l.length)
const l = [6, n(5)];;print(l.length)
const x: M = 5;;print(x as f64)
const x: M = 5.5;;print(x as f64)
const y = 5;;const x: M = y;;print(x as f64)
const l: N[][] = [[5], []];;l[1].push(3);;print(l[1].length)
const l = [[5]];;const m: N[][] = l;;print(m.length)
const p = { a: [5], b: 1 };;const q: { a: N[], b: i32 } = p;;print(q.b)
let x: N = 5;;x = 6;;print(x as i32)
let x: N = 5;;const y = 6;;x = y;;print(x as i32)
export const r: P = { a: 5, b: 2 };;print(r.b)
export function g(b: i32): P { return { a: n(b), b } };;print(g(3).b)
export let l: N[] = [5];;export function g(b: i32): N[] { l.push(n(b));;return l };;print(g(3).length)'''.split('\n')
env = dict(os.environ, PATH='/home/user/vl/node_modules/.bin:' + os.environ['PATH'], BINARYEN_CORES='1')
def run(c, f, *o):
    p = subprocess.run(['/tmp/b/' + c, 'run', *o, f], capture_output=True, text=True, env=env, timeout=60)
    t = p.stdout + p.stderr
    e = [l for l in t.split('\n') if l.startswith('[ERROR]') or l.startswith('Error')]
    return ('E ' + e[0][:150]) if e else 'rc%d %s' % (p.returncode, t[:80].replace('\n', '|'))
def one(ic):
    i, c = ic
    f = '/tmp/ho/k/k%02d.vl' % i
    open(f, 'w').write(HEAD + c.replace(';;', '\n') + '\n')
    return c, run('14010f.old', f), run('14010f', f), run('14010f', f, '-O')
same = both = 0
with ThreadPoolExecutor(4) as ex:
    for c, a, b, o in ex.map(one, enumerate(CASES)):
        if a == b == o: same += 1
        elif a[0] == b[0] == o[0] == 'E' and 'not built' not in b: both += 1
        else: print(c, '\n   old', a, '\n   new', b, '\n   -O ', o if o != b else 'same')
print('same', same, 'both refuse', both, 'of', len(CASES))
