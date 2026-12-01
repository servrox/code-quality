import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";

import { loadConfig } from "../quality/config.mjs";
import { selectTargets } from "../quality/targets.mjs";
import { fixture, lintGate } from "./quality-lint-pass-fixture.mjs";

const unformatted = "export const value=1;\n";
const formatted = "export const value = 1;\n";

void test("directory and native explicit paths share one normalized file identity", async (context) => {
  const { root, configure, write, read, run } = fixture(context);
  configure({ lint: { config: "lint.json" } });
  write("src/nested/index.mjs", unformatted);
  const paths = ["src/nested", path.join("src", "nested", "index.mjs"), "src/./nested/index.mjs"];
  const targets = selectTargets(root, await loadConfig(root), { mode: "fix", paths });
  assert.deepEqual(targets, {
    lint: ["src/nested/index.mjs"],
    format: ["src/nested/index.mjs"],
    full: false,
  });

  const fixed = run(["fix", "--", ...paths]);
  assert.equal(fixed.status, 0, fixed.stderr || fixed.stdout);
  assert.equal(read("src/nested/index.mjs"), formatted);
  const checked = run(["check", "--json", "--", ...paths]);
  assert.equal(checked.status, 0, checked.stderr || checked.stdout);
  assert.equal(lintGate(checked.stdout).checked, 1);
});

void test(
  "fix preserves line breaks in explicit and directory source paths",
  { skip: process.platform === "win32" },
  (context) => {
    const { configure, write, read, run } = fixture(context);
    configure({ lint: { config: "lint.json" } });
    const files = ["src/line\nbreak.mjs", "src/carriage\rreturn.mjs", "src/windows\r\nline.mjs"];

    for (const paths of [files, ["src"]]) {
      for (const file of files) {
        write(file, unformatted);
      }
      const fixed = run(["fix", "--", ...paths]);
      assert.equal(fixed.status, 0, fixed.stderr || fixed.stdout);
      for (const file of files) {
        assert.equal(read(file), formatted);
      }
      for (const mode of ["check", "report"]) {
        const checked = run([mode, "--json", "--", ...paths]);
        assert.equal(checked.status, 0, checked.stderr || checked.stdout);
        assert.equal(
          lintGate(checked.stdout).checked,
          paths === files ? files.length : files.length + 1
        );
      }
    }
  }
);

void test(
  "line-break paths still honor native ignores before any fixes",
  { skip: process.platform === "win32" },
  (context) => {
    const { configure, json, write, read, run } = fixture(context);
    configure({ lint: { config: "lint.json" } });
    const ignored = "src/ignored\nfile.mjs";
    for (const config of ["lint.json", "fmt.json"]) {
      json(config, { ignorePatterns: ["src/ignored*"] });
    }
    write(ignored, unformatted);
    write("src/index.mjs", unformatted);

    const fixed = run(["fix", "--", "src/index.mjs", ignored]);
    assert.equal(fixed.status, 1, fixed.stderr || fixed.stdout);
    assert.match(fixed.stderr, /Neither Oxlint nor Oxfmt checked/u);
    assert.equal(read("src/index.mjs"), unformatted);
    assert.equal(read(ignored), unformatted);
  }
);
