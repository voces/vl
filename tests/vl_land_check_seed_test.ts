// `scripts/land-check.sh` in a checkout with no seed of its own says so, loudly, before it asks
// anything of GitHub: it never borrows another checkout's seed, which may predate this tree and
// would read as the PR's build failure.
const script = new URL("../scripts/land-check.sh", import.meta.url).pathname;

Deno.test("land-check: a worktree with no seed is refused as seedless, though its main checkout has one", async () => {
  const dir = await Deno.makeTempDir({ prefix: "vl-landcheck-" });
  try {
    const git = (args: string[]) =>
      new Deno.Command("git", {
        args,
        cwd: dir,
        stdout: "null",
        stderr: "null",
      }).output();
    await git(["init", "-q"]);
    await Deno.writeTextFile(`${dir}/README`, "x\n");
    await git(["add", "README"]);
    await git([
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "commit",
      "-qm",
      "x",
    ]);
    await git(["worktree", "add", "-q", "wt"]);
    // The main checkout has a host and a seed; the worktree has neither.
    const host = `${dir}/scripts/vl-host/target/release`;
    await Deno.mkdir(host, { recursive: true });
    await Deno.writeTextFile(`${host}/vl`, "#!/bin/sh\nexit 0\n");
    await Deno.chmod(`${host}/vl`, 0o755);
    await Deno.mkdir(`${dir}/build`);
    await Deno.writeTextFile(`${dir}/build/vl-compiler.wasm`, "");
    await Deno.copyFile(script, `${dir}/wt/land-check.sh`);
    const out = await new Deno.Command("bash", {
      args: [`${dir}/wt/land-check.sh`, "1"],
      cwd: `${dir}/wt`,
      stdout: "piped",
      stderr: "piped",
    }).output();
    const text = new TextDecoder().decode(out.stdout);
    const want = "LAND-NO: no seed for this tree (run refresh-compiler.sh)";
    if (
      out.code !== 1 || !text.includes(want) || text.includes("does not build")
    ) {
      throw new Error(
        `want exit 1 and "${want}", got exit ${out.code}: ${text}`,
      );
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
