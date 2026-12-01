import assert from "node:assert/strict";
import { existsSync, symlinkSync } from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { test } from "node:test";

import { z } from "zod";

import { scripts } from "../quality/setup.mjs";
import { fixture, lintGate, provider } from "./quality-lint-pass-fixture.mjs";

const exception = { exception: { owner: "test", reason: "Isolate lint", revisit: "After test" } };
const storedFailure = {
  version: 1,
  entries: { '["tsconfig.json","typescript(tsconfig-error)","Invalid tsconfig"]': [100] },
};

const typeAwareFixture = (context: TestContext) => {
  const consumer = fixture(context);
  symlinkSync(path.join(provider, "node_modules"), path.join(consumer.root, "node_modules"), "dir");
  consumer.json("package.json", {
    name: "lint-failures-test",
    private: true,
    type: "module",
    devDependencies: { "@servrox/code-quality": "latest" },
    scripts,
  });
  consumer.configure({ deadcode: exception, duplicates: exception, architecture: exception });
  consumer.json("lint.json", {
    options: { typeAware: true },
    plugins: ["typescript"],
    rules: { "typescript/no-floating-promises": "error" },
  });
  consumer.json("tsconfig.json", { include: ["src"], compilerOptions: { strict: "invalid" } });
  consumer.write("src/index.ts", "Promise.resolve(1);\nexport const accepted = 1;\n");
  return consumer;
};

void test("invalid tsconfig cannot create or prune a lint baseline", (context) => {
  const { root, json, read, run } = typeAwareFixture(context);
  const created = run(["baseline", "create", "lint"]);
  assert.equal(created.status, 1, created.stdout || created.stderr);
  assert.match(created.stderr, /configuration.*before baselining/u);
  assert.equal(existsSync(path.join(root, "baseline.json")), false);

  json("baseline.json", { version: 1, entries: {} });
  const before = read("baseline.json");
  const pruned = run(["baseline", "prune", "lint"]);
  assert.equal(pruned.status, 1, pruned.stdout || pruned.stderr);
  assert.equal(read("baseline.json"), before);
});

void test("a handwritten analyzer allowance blocks check and doctor", (context) => {
  const { json, run } = typeAwareFixture(context);
  json("baseline.json", storedFailure);
  const checked = run(["check", "--json"]);
  assert.equal(checked.status, 1, checked.stdout || checked.stderr);
  assert.equal(lintGate(checked.stdout).status, "blocked");
  assert.match(lintGate(checked.stdout).error ?? "", /configuration.*baseline/u);

  json("tsconfig.json", { include: ["src"], compilerOptions: { strict: true, noEmit: true } });
  const doctor = run(["doctor", "--json"]);
  assert.equal(doctor.status, 1, doctor.stdout || doctor.stderr);
  assert.equal(lintGate(doctor.stdout).status, "blocked");
  assert.match(lintGate(doctor.stdout).error ?? "", /configuration.*baseline/u);
});

void test("lint reports retain actionable native configuration help", (context) => {
  const { json, run } = typeAwareFixture(context);
  json("baseline.json", { version: 1, entries: {} });
  const result = run(["report", "--json", "--", "src/index.ts"]);
  assert.equal(lintGate(result.stdout).status, "failed", result.stdout);
  const report = z
    .object({
      gates: z.array(
        z.object({
          name: z.string(),
          findings: z.array(z.object({ rule: z.string(), help: z.string().optional() })).optional(),
        })
      ),
    })
    .parse(JSON.parse(result.stdout));
  const failure = report.gates
    .find(({ name }) => name === "lint")
    ?.findings?.find(({ rule }) => rule === "typescript(tsconfig-error)");
  assert.match(failure?.help ?? "", /strict.*boolean/u);
  const text = run(["report", "--", "src/index.ts"]);
  assert.match(text.stdout, /strict.*boolean/u);
});

void test("parser and plugin initialization failures never create a baseline", (context) => {
  const { root, json, write, run } = fixture(context);
  write("src/index.mjs", "export const = 1;\n");
  const parser = run(["baseline", "create", "lint"]);
  assert.equal(parser.status, 1, parser.stdout || parser.stderr);
  assert.match(parser.stderr, /unclassified Oxlint/u);
  assert.equal(existsSync(path.join(root, "baseline.json")), false);

  json("lint.json", { jsPlugins: ["./missing-plugin.mjs"] });
  const plugin = run(["baseline", "create", "lint"]);
  assert.equal(plugin.status, 1, plugin.stdout || plugin.stderr);
  assert.match(plugin.stderr, /Failed to load JS plugin/u);
  assert.equal(existsSync(path.join(root, "baseline.json")), false);
});

void test("doctor inspects native type-aware settings without a repeated suite flag", (context) => {
  const { json, run } = typeAwareFixture(context);
  json("baseline.json", { version: 1, entries: {} });
  const result = run(["doctor", "--json"]);
  assert.equal(result.status, 1, result.stdout || result.stderr);
  assert.match(result.stdout, /typescript.*blocked/u);
  assert.match(result.stdout, /TS5024.*strict/u);
});
