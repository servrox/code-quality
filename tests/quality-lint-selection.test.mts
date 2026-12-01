import assert from "node:assert/strict";
import { cpSync, mkdirSync, readdirSync, realpathSync, symlinkSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { fixture, lintGate, provider } from "./quality-lint-pass-fixture.mjs";

void test("named-scope fix and report use the same approved baseline as explicit files", (context) => {
  const { json, write, run } = fixture(context);
  json("lint.json", { rules: { "max-lines": ["error", { max: 1 }] } });
  write("src/index.mjs", "export const first = 1;\nexport const second = 2;\n");
  assert.equal(run(["baseline", "create", "lint"]).status, 0);
  assert.equal(run(["fix", "--", "src/index.mjs"]).status, 0);
  const fixed = run(["fix", "--scope", "selected"]);
  assert.equal(fixed.status, 0, fixed.stdout || fixed.stderr);
  assert.match(fixed.stdout, /lint: baseline/u);
  const report = run(["report", "--json", "--scope", "selected"]);
  assert.equal(lintGate(report.stdout).status, "baseline", report.stdout);
  assert.equal(lintGate(report.stdout).regressions?.length, 0);
  assert.equal(run(["check", "--scope", "selected"]).status, 1);
});

void test("disjoint and overlapping lint passes report their own file counts", (context) => {
  const { configure, json, write, run } = fixture(context);
  write("one/index.mjs", "export const one = 1;\n");
  write("two/index.mjs", "export const two = 2;\n");
  json("both.json", {});
  configure({
    roots: ["one", "two"],
    lint: {
      passes: [
        { config: "lint.json", roots: ["one"] },
        { config: "extra.json", roots: ["two"] },
        { config: "both.json", roots: ["one", "two"] },
      ],
    },
  });
  const result = run(["report", "--json", "--", "one/index.mjs", "two/index.mjs"]);
  const gate = lintGate(result.stdout);
  assert.deepEqual(
    gate.passes?.map(({ id, checked }) => [id, checked]),
    [
      ["lint.json", 1],
      ["extra.json", 1],
      ["both.json", 2],
    ]
  );
  assert.equal(gate.checked, undefined, "An aggregate must not pretend to be a unique-file count.");
  const text = run(["check", "--", "one/index.mjs", "two/index.mjs"]);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /lint\.json.*1 checked/u);
  assert.match(text.stdout, /extra\.json.*1 checked/u);
  assert.match(text.stdout, /both\.json.*2 checked/u);
});

const withoutTypePeer = (root: string) => {
  const installation = path.join(root, "provider");
  mkdirSync(path.join(installation, "node_modules"), { recursive: true });
  for (const name of ["package.json", "quality", "src", "check", "jscpd", "dependency-cruiser"]) {
    cpSync(path.join(provider, name), path.join(installation, name), { recursive: true });
  }
  for (const name of readdirSync(path.join(provider, "node_modules"))) {
    if (!name.startsWith(".") && name !== "oxlint-tsgolint") {
      symlinkSync(
        realpathSync(path.join(provider, "node_modules", name)),
        path.join(installation, "node_modules", name),
        "dir"
      );
    }
  }
  return installation;
};

void test("unselected type-aware passes do not block checks or post-fix validation", (context) => {
  const { root, configure, write, read, run } = fixture(context);
  const installation = withoutTypePeer(root);
  write("typed/index.ts", "export const value: number = 1;\n");
  configure({
    roots: ["src", "typed"],
    lint: {
      passes: [
        { config: "lint.json", roots: ["src"] },
        { config: "extra.json", roots: ["typed"], typeAware: true },
      ],
    },
  });
  const check = run(["check", "--json", "--", "src/index.mjs"], installation);
  assert.equal(check.status, 0, check.stdout || check.stderr);
  assert.equal(lintGate(check.stdout).status, "passed");
  const report = run(["report", "--json", "--scope", "selected"], installation);
  assert.equal(report.status, 0, report.stdout || report.stderr);
  write("src/index.mjs", "export const value=1;\n");
  const fixed = run(["fix", "--scope", "selected"], installation);
  assert.equal(fixed.status, 0, fixed.stdout || fixed.stderr);
  assert.equal(read("src/index.mjs"), "export const value = 1;\n");
  const typed = run(["check", "--json", "--", "typed/index.ts"], installation);
  assert.equal(typed.status, 1);
  assert.match(lintGate(typed.stdout).error ?? "", /oxlint-tsgolint/u);
  const needsFormat = "export const value=1;\n";
  write("src/index.mjs", needsFormat);
  const mixed = run(["fix", "--", "src/index.mjs", "typed/index.ts"], installation);
  assert.equal(mixed.status, 1);
  assert.equal(read("src/index.mjs"), needsFormat);
});

void test("native type-aware options require the peer only for selected passes and doctor", (context) => {
  const { root, configure, json, write, read, run } = fixture(context);
  const installation = withoutTypePeer(root);
  write("typed/index.ts", "export const value: number = 1;\n");
  json("extra.json", { options: { typeAware: true } });
  configure({
    roots: ["src", "typed"],
    lint: {
      passes: [
        { config: "lint.json", roots: ["src"] },
        { config: "extra.json", roots: ["typed"] },
      ],
    },
  });

  const doctor = run(["doctor", "--json"], installation);
  assert.equal(lintGate(doctor.stdout).status, "blocked", doctor.stdout);
  assert.match(lintGate(doctor.stdout).error ?? "", /Install the oxlint-tsgolint peer/u);
  const check = run(["check", "--json", "--", "src/index.mjs"], installation);
  assert.equal(check.status, 0, check.stdout || check.stderr);
  const typed = run(["check", "--json", "--", "typed/index.ts"], installation);
  assert.equal(typed.status, 1, typed.stdout || typed.stderr);
  assert.match(lintGate(typed.stdout).error ?? "", /Install the oxlint-tsgolint peer/u);
  const needsFormat = "export const value=1;\n";
  write("src/index.mjs", needsFormat);
  const mixed = run(["fix", "--", "src/index.mjs", "typed"], installation);
  assert.equal(mixed.status, 1, mixed.stdout || mixed.stderr);
  assert.match(mixed.stderr, /Install the oxlint-tsgolint peer/u);
  assert.equal(read("src/index.mjs"), needsFormat);
});

for (const native of [false, true]) {
  void test(`${native ? "native" : "suite"} type-aware passes ignored by the selection do not require the peer`, (context) => {
    const { root, configure, json, write, read, run } = fixture(context);
    const installation = withoutTypePeer(root);
    const formatted = "export const value = 1;\n";
    const unformatted = "export const value=1;\n";
    write("src/test/index.mjs", formatted);
    write("src/typed.ts", unformatted);
    json("lint.json", {
      ignorePatterns: ["src/test/**"],
      ...(native && { options: { typeAware: true } }),
    });
    configure({
      lint: {
        passes: [
          { config: "lint.json", ...(native ? {} : { typeAware: true }) },
          { config: "extra.json" },
        ],
      },
      scopes: { selected: ["src/test/*.mjs"] },
    });

    for (const selection of [
      ["--", "src/test/index.mjs"],
      ["--", "src/test"],
      ["--scope", "selected"],
    ]) {
      const check = run(["check", "--json", ...selection], installation);
      assert.equal(check.status, 0, check.stdout || check.stderr);
      assert.deepEqual(
        lintGate(check.stdout).passes?.map(({ id, checked }) => [id, checked]),
        [
          ["lint.json", 0],
          ["extra.json", 1],
        ]
      );

      write("src/test/index.mjs", unformatted);
      const fixed = run(["fix", ...selection], installation);
      assert.equal(fixed.status, 0, fixed.stdout || fixed.stderr);
      assert.equal(read("src/test/index.mjs"), formatted);
    }

    write("src/test/index.mjs", unformatted);
    const mixed = run(["fix", "--", "src/test", "src/typed.ts"], installation);
    assert.equal(mixed.status, 1, mixed.stdout || mixed.stderr);
    assert.match(mixed.stderr, /Install the oxlint-tsgolint peer/u);
    assert.equal(read("src/test/index.mjs"), unformatted);
    assert.equal(read("src/typed.ts"), unformatted);

    // Full validation still requires the configured peer, including entirely ignored passes.
    json("lint.json", {
      ignorePatterns: ["src/**"],
      ...(native && { options: { typeAware: true } }),
    });
    for (const command of ["check", "doctor"]) {
      const result = run([command, "--json"], installation);
      assert.equal(result.status, 1, result.stdout || result.stderr);
      assert.match(lintGate(result.stdout).error ?? "", /Install the oxlint-tsgolint peer/u);
    }
  });
}

void test("an ignored multipass scope still reports no supported files", (context) => {
  const { configure, json, run } = fixture(context);
  for (const file of ["lint.json", "extra.json", "fmt.json"]) {
    json(file, { ignorePatterns: ["src/**"] });
  }
  configure({ lint: { passes: [{ config: "lint.json" }, { config: "extra.json" }] } });
  const result = run(["check", "--json", "--scope", "selected"]);
  assert.equal(result.status, 1, result.stdout);
  assert.equal(lintGate(result.stdout).status, "no-files");
  assert.match(result.stdout, /No supported files/u);
});
