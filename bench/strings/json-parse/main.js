// json-parse — see main.vl
const REPS = 400;

function doc() {
  const parts = [];
  for (let i = 0; i < 200; i++) {
    const kind = i % 3 === 0 ? "x" : "y";
    parts.push(`{"id":"r${i}","kind":"${kind}","n":${i * 37},"x":${i * 0.25},"done":${i % 2 === 0},"tags":["a","b${i % 9}"],"note":null}`);
  }
  return "[" + parts.join(",") + "]";
}

function main() {
  const text = doc();
  let objs = 0, sum = 0;
  for (let r = 0; r < REPS; r++) {
    const t = JSON.parse(text);
    for (const o of t) {
      objs++;
      sum += o.n;
      if (o.kind === "x") sum += 1;
    }
  }
  console.log(objs);
  console.log(sum);
}

main();
