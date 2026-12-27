import pair,num,sys
pair.D[:]=['function a(x, y) { return [x, y].%s }'%m for m in ['includes(x)','includes(7)','indexOf(y)','lastIndexOf(y)','concat([y]).length','concat([x]).length','some((q) => q == y)','filter((q) => q != x).length','fill(y).length','slice(0, 1).includes(y)','find((q) => q == y) == y']]+[
'function a(x, y) { const xs = [x, y]\n  xs.push(x)\n  xs.push(y)\n  xs[0] = y\n  xs[1] = x\n  return xs.length }',
'function b<T>(xs: T[], q: T): i32 { return xs.length }\nfunction a(x, y) { return b([x, y], y) + b([y, x], x) }','function b<T>(q: T, xs: T[]): i32 { return xs.length }\nfunction a(x, y) { return b(y, [x, y]) }',
'function b<T>(p: T, q: T): T[] { return [p, q] }\nfunction a(x, y) { return b(x, y).length + b(y, x).length }','function b<T>(p: T | null, q: T): T { return p ?? q }\nfunction a(x, y) { return b(x, y) }',
'function a(x, y) { const m = Map([["a", x]])\n  m["b"] = x\n  return m.size + [m["a"] ?? y].length }','function a(x, y) { const s = Set([x])\n  s.add(x)\n  return s.has(x) }','function a(x: @A, y: @B) { const s: Set<@A | @B> = Set([x, y])\n  return s.has(y) }',
'function a(x: @A, y: @B) { const xs: (@A | @B)[] = [x, y]\n  return xs.includes(y) && xs.includes(x) }','function a(x: @A, y: @B) { const xs: (@A | string)[] = [x, "s"]\n  return xs.includes(x) }','function a(x: @A, y: @B) { const xs: (@A | null)[] = [x, null]\n  return xs.includes(x) && xs.includes(null) }',
'function a(x: @A, y: @B) { const o: { v: @A | string } = { v: x }\n  o.v = "t"\n  o.v = x\n  return o.v == x }','function a(x, y) { return [[x], [y]].length }','function a(x, y) { return [x, x].concat([1]).join(",") }','function a(x, y) { return [1, x].includes(x) && [x, 1].includes(1) }',
'function a(x, y) { return [x, "s"].includes(x) }','function a(x, y) { return [x, null].includes(x) }','function a(x, y) { return [{ v: x }, { v: x }].map((q) => q.v).includes(x) }','function b(f: (@A) => @B, v: @A) { return f(v) }\nfunction a(x, y) { return b((q) => y, x) }']
pair.full[:]=[(k,p,q) for k in range(len(pair.D)) for p in ['I1','L1','F1','G1'] for q in ['I1','I2','L2','F2','G2']]
import collections,concurrent.futures as cf
exec(open('pair.py').read().split("if __name__=='__main__':")[1].replace('\n    ','\n').strip('\n').replace('full','pair.full').replace('(one,','(pair.one,'))
