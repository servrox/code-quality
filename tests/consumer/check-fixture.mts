import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export const createCheckFixture = (context: TestContext, cli: string) => {
  const root = mkdtempSync(path.join(tmpdir(), "quality-check-cli-"));
  context.after(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf-8", stdio: "pipe" });

  const write = (file: string, contents: string) => {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, contents);
  };

  const run = (args: string[], cwd: string = root) => {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd,
      encoding: "utf-8",
      maxBuffer: 5 * 1024 * 1024,
      timeout: 15_000,
    });
    assert.ifError(result.error);
    const output = result.stdout + result.stderr;
    assert.equal(result.signal, null, output);
    assert.notEqual(result.status, null, output);
    return { status: result.status, output };
  };

  git("init", "-q");
  write(
    ".oxlintrc.json",
    JSON.stringify({ categories: { correctness: "off" }, rules: { "no-debugger": "error" } })
  );
  write(".oxfmtrc.json", JSON.stringify({ singleQuote: true, semi: false }));

  return { git, root, run, write };
};
