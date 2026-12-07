// keyword-match — see main.vl
const WORDS = [
  "const", "x", "=", "value", "let", "if", "count", "return", "total", "while",
  "index", "fn", "else", "a1", "for", "items", "in", "match", "name", "result",
];

const LEN = 400000;
const PASSES = 600;

function buildInput(n) {
  let s = "";
  let i = 0;
  while (s.length < n) {
    const k = (i * 7 + Math.trunc(i / 3) * 13) % WORDS.length;
    s = s + WORDS[k] + " ";
    i++;
  }
  return s.slice(0, n);
}

function main() {
  const s = buildInput(LEN);
  let kw = 0;
  let idents = 0;
  let identLen = 0;
  let last = "";
  for (let r = 0; r < PASSES; r++) {
    let start = 0;
    for (let j = 0; j <= s.length; j++) {
      if (j === s.length || s.charCodeAt(j) === 32) {
        if (j > start) {
          const w = s.slice(start, j);
          if (w === "const" || w === "let" || w === "if" || w === "else" || w === "while") {
            kw++;
          } else if (w === "for" || w === "in" || w === "match" || w === "fn") {
            kw++;
          } else if (w === "return") {
            kw++;
            if (r === PASSES - 1) last = w;
          } else {
            idents++;
            identLen += w.length + w.charCodeAt(0);
          }
        }
        start = j + 1;
      }
    }
  }
  console.log(kw);
  console.log(idents);
  console.log(identLen);
  console.log(last);
}

main();
