const n = 200_000;
const passes = 20;

function mk(i) {
  if (i % 3 === 0) return { y: i };
  return { x: i };
}

function main() {
  const us = [];
  for (let i = 0; i < n; i++) us.push(mk(i));
  let s = 0;
  for (let r = 0; r < passes; r++) {
    for (const u of us) {
      if ("x" in u) s = (s + u.x) | 0; else s = (s + u.y) | 0;
    }
  }
  console.log(s | 0);
}
main();
