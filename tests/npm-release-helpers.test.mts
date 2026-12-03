import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const run = (scenario: string) => {
  const directory = mkdtempSync(path.join(tmpdir(), "npm-release-helpers-"));
  try {
    const result = spawnSync("bash", ["tests/fixtures/npm-release-helpers.sh", scenario], {
      encoding: "utf-8",
      env: { ...process.env, RELEASE_HELPER_STATE: directory },
      timeout: 10_000,
    });
    assert.ifError(result.error);
    assert.doesNotMatch(result.stdout + result.stderr, /fixture-(?:read|release)-token/u);
    const calls = readFileSync(path.join(directory, "calls"), "utf-8").trim().split("\n");
    return { ...result, calls };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

const completionCases = [
  ["complete", "0", ""],
  ["absent", "1", ""],
  ["ref-error", "2", "HTTP 503"],
  ["annotated-error", "2", "HTTP 503"],
  ["annotated-malformed", "2", "parse error"],
] as const;

for (const [scenario, status, error] of completionCases) {
  void test(`release completion distinguishes ${scenario}`, () => {
    const result = run(scenario);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), status);
    assert.ok(result.stderr.includes(error), result.stderr);
    assert.ok(result.calls.every((call) => call.startsWith("read\tfixture-read-token\t")));
  });
}

void test("release creation uses the App token only for release and tag writes", () => {
  const result = run("create");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "created\n");
  assert.equal(result.stderr, "");
  assert.deepEqual(
    result.calls.filter((call) => call.startsWith("write\t")),
    ["write\tfixture-release-token\tgit/refs", "write\tfixture-release-token\treleases"]
  );
  const reads = result.calls.filter((call) => call.startsWith("read\t"));
  assert.ok(reads.includes("read\tfixture-read-token\tbranches/main"));
  assert.ok(reads.includes("read\tfixture-read-token\tgit/ref/tags/v0.6.1"));
  assert.ok(reads.every((call) => call.startsWith("read\tfixture-read-token\t")));
});

void test("a missing release App token stops before any tag or release write", () => {
  const result = run("missing-token");
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Set the release App token/u);
  assert.ok(result.calls.every((call) => call.startsWith("read\tfixture-read-token\t")));
});

void test("promoting an existing release keeps issue updates on the Actions token", () => {
  const result = run("promote");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "ready\n");
  assert.equal(result.stderr, "");
  assert.deepEqual(
    result.calls.filter((call) => call.startsWith("write\t")),
    ["write\tfixture-release-token\treleases/7"]
  );
  assert.deepEqual(
    result.calls.filter((call) => call.startsWith("issue-write\t")),
    [
      "issue-write\tfixture-read-token\tissues/13/labels",
      "issue-write\tfixture-read-token\tissues/13/labels/autorelease%3A%20pending",
      "issue-write\tfixture-read-token\tissues/14",
    ]
  );
  const reads = result.calls.filter((call) => call.startsWith("read\t"));
  assert.ok(reads.includes("read\tfixture-read-token\treleases/tags/v0.6.1"));
  assert.ok(reads.every((call) => call.startsWith("read\tfixture-read-token\t")));
});
