import child from "node:child_process";
import process from "node:process";
const t0 = Date.now();
const say = (...x) => console.log(`[${Date.now() - t0}]`, ...x);
function guard(p) {
  const g = child.spawn("/bin/sh", ["-c", 'read -r _; kill -9 "$1"', "sh", String(p.pid)], { stdio: ["pipe", "ignore", "ignore"], detached: true });
  g.on("error", (e) => say("guard error", e.message));
  g.stdin.on("error", (e) => say("guard stdin", e.message));
  g.on("exit", (...x) => say("guard exit", ...x));
  g.unref();
  say("guard unref", typeof g.stdin?.unref);
  g.stdin?.unref?.();
  p.on("exit", () => g.kill("SIGKILL"));
}
async function one(name, cmd, args, { input = "", tie = true, act = null } = {}) {
  say("==", name);
  let p;
  try {
    p = child.spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
  } catch (e) {
    say("throws", e.code);
    return;
  }
  const seen = [];
  let n = 0;
  const ended = new Promise((f) => {
    for (const e of ["error", "exit", "close"]) p.on(e, (...x) => (seen.push(`${e}(${x.map((v) => v?.code ?? v)})`), e === "close" && f()));
    setTimeout(f, 4000);
  });
  for (const k of ["stdin", "stdout", "stderr"]) for (const e of ["end", "finish", "close", "error"]) p[k]?.on(e, (x) => seen.push(`${k}.${e}${x?.code ? ":" + x.code : ""}`));
  p.stdout?.on("data", (c) => (n += c.length));
  p.stderr?.on("data", () => {});
  if (p.pid === undefined) say("no pid");
  else if (tie) guard(p);
  p.stdin?.end(input);
  if (act) setTimeout(() => act(p), 300);
  await ended;
  say(name, n, seen.join(" "));
}
const big = new Uint8Array(1000000).fill(65);
const drop = (p) => [p.stdout, p.stderr].forEach((s) => s.destroy());
if (process.argv[2] === "left") {
  const p = child.spawn("sleep", ["0.2"], { stdio: ["pipe", "pipe", "pipe"] });
  guard(p);
  p.stdin.end();
  p.stdout.on("data", () => {});
  p.on("close", () => say("closed; nothing is left"));
} else if (process.argv[2] === "apart") {
  child.spawn("sleep", ["6"], { stdio: ["ignore", "ignore", "ignore"], detached: true }).unref();
  say("nothing is left");
} else {
  await one("echo", "sh", ["-c", "echo hi"]);
  await one("echo untied", "sh", ["-c", "echo hi"], { tie: false });
  await one("cat big", "cat", [], { input: big });
  await one("true big", "true", [], { input: big });
  await one("true big untied", "true", [], { input: big, tie: false });
  await one("kill", "sh", ["-c", "kill -9 $$"]);
  await one("none", "no-such-program", []);
  await one("cancel", "sh", ["-c", "sleep 60"], { act: (p) => (p.stdin.destroy(), p.on("exit", () => drop(p)), p.kill("SIGTERM")) });
  await one("held, then dropped", "sh", ["-c", "sleep 9 & echo hi"], { act: drop });
  await one("held, stdin destroyed", "sh", ["-c", "sleep 9 & echo hi"], { act: (p) => (p.stdin.destroy(), drop(p)) });
  say("end");
}
