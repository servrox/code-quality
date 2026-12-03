import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const cases = [
  ["completed manual recovery accepts a failed receipt upload", "completed", true, "ready", ""],
  [
    "an unfinished release still requires a successful staging job",
    "unfinished",
    false,
    "",
    "The trusted staging job did not succeed.",
  ],
  [
    "completed manual recovery rejects a mismatching staging run",
    "wrong-run",
    false,
    "",
    "npm provenance does not match the protected-main staging run.",
  ],
  [
    "completed manual recovery rejects a release PR from a different App",
    "wrong-pr",
    false,
    "",
    "Expected one merged Release Please App PR for this commit",
  ],
] as const;

for (const [name, scenario, accepted, stdout, stderr] of cases) {
  void test(name, () => {
    const directory = mkdtempSync(path.join(tmpdir(), "release-recovery-"));
    const calls = path.join(directory, "calls");
    try {
      const result = spawnSync("bash", ["tests/fixtures/npm-release-recovery.sh", scenario], {
        cwd: root,
        env: { ...process.env, RELEASE_TEST_CALLS: calls, GH_TOKEN: "test-token" },
        encoding: "utf-8",
        timeout: 10_000,
      });
      assert.ifError(result.error);
      assert.equal(result.status === 0, accepted, result.stdout + result.stderr);
      assert.equal(result.stdout.trim(), stdout);
      assert.ok(result.stderr.includes(stderr), result.stderr);
      const requests = readFileSync(calls, "utf-8");
      assert.doesNotMatch(requests, /^write /mu);
      assert.doesNotMatch(requests, /^gh run download /mu);
      if (scenario === "completed") {
        assert.match(requests, /attestations\/@servrox%2fcode-quality@0\.6\.1/u);
        assert.match(requests, /commits\/a{40}\/pulls/u);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
}
