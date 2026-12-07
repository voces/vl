const doc = '{"id": 42, "name": "alice", "score": 3.5, "note": null}'
const n = 200000; let sum = 0
for (let k = 0; k < 3; k++) {
const t0 = process.hrtime.bigint()
for (let i = 0; i < n; i++) { const j = JSON.parse(doc); sum += j.score + j.id }
const t1 = process.hrtime.bigint()
console.log(sum, Number(t1 - t0) / n)
}
