import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const run = (scenario: string) =>
  spawnSync("bash", ["tests/fixtures/npm-release.sh", scenario], { encoding: "utf-8" });

const cases = [
  ["notify", 0, "issue created", ""],
  ["notify-completed", 0, "close", ""],
  ["pending", 0, "pending", ""],
  ["wrong-version", 1, "", "manifest"],
  ["publish", 0, "create\ntagged\nclose\nready", ""],
  ["bad-hash", 1, "", "SHA-256"],
  ["bad-tag", 1, "", "different commit"],
  ["late-issue", 0, "create\ntagged\nclose\nready", ""],
  ["partial", 0, "tagged\nclose\nready\nready", ""],
  ["newer", 1, "", "newer"],
  ["wrong-candidate", 1, "", "different candidate"],
  ["failed-receipt", 1, "", "missing staging evidence"],
] as const;

for (const [scenario, code, stdout, stderr] of cases) {
  void test(scenario, () => {
    const result = run(scenario);
    assert.equal(result.status, code, result.stderr);
    assert.equal(result.stdout.trim(), stdout);
    assert.ok(result.stderr.includes(stderr), result.stderr);
  });
}
