import assert from "node:assert/strict";
import fs, { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import type { TestContext } from "node:test";
import { test } from "node:test";

import { parseCommand } from "../quality/cli-args.mjs";
import { loadConfig } from "../quality/config.mjs";
import { selectTargets } from "../quality/targets.mjs";
import { fixture as lintFixture, lintGate } from "./quality-lint-pass-fixture.mjs";

const unformatted = "export const value=1;\n";
const formatted = "export const value = 1;\n";

const fixture = (context: TestContext) => {
  const consumer = lintFixture(context);
  consumer.configure({ lint: { config: "lint.json" } });
  return consumer;
};

void test("all fixes maintained files across configured roots and respects native ignores", (context) => {
  const { configure, json, write, read, run } = fixture(context);
  configure({ roots: ["src", "packages"], lint: { config: "lint.json" } });
  json("fmt.json", { ignorePatterns: ["**/ignored.mjs"] });
  for (const file of [
    "src/index.mjs",
    "src/ignored.mjs",
    "packages/lib/index.mjs",
    "other/a.mjs",
  ]) {
    write(file, unformatted);
  }

  const result = run(["fix", "--scope", "all"]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(read("src/index.mjs"), formatted);
  assert.equal(read("packages/lib/index.mjs"), formatted);
  assert.equal(read("src/ignored.mjs"), unformatted);
  assert.equal(read("other/a.mjs"), unformatted);
});

void test("a configured all scope takes precedence for fix, check, and report", (context) => {
  const { configure, write, read, run } = fixture(context);
  configure({ lint: { config: "lint.json" }, scopes: { all: ["src/index.mjs"] } });
  write("src/index.mjs", unformatted);
  write("src/other.mjs", unformatted);
  const fix = run(["fix", "--scope", "all"]);
  assert.equal(fix.status, 0, fix.stderr || fix.stdout);
  assert.equal(read("src/index.mjs"), formatted);
  assert.equal(read("src/other.mjs"), unformatted);

  for (const mode of ["check", "report"]) {
    const result = run([mode, "--json", "--scope", "all"]);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(lintGate(result.stdout).checked, 1);
  }
});

void test("fix recursively selects directories and explicit files without changing siblings", (context) => {
  const { write, read, run } = fixture(context);
  for (const file of ["src/folder/one.mjs", "src/folder/nested/two.mjs", "src/other.mjs"]) {
    write(file, unformatted);
  }
  write("src/folder/unsupported.xyz", "not source\n");
  const result = run(["fix", "--", "src/folder", "src/index.mjs", "src/folder/nested"]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(read("src/folder/one.mjs"), formatted);
  assert.equal(read("src/folder/nested/two.mjs"), formatted);
  assert.equal(read("src/other.mjs"), unformatted);
  assert.equal(read("src/folder/unsupported.xyz"), "not source\n");
});

void test("directory selection deduplicates nested folders and files for every lint pass", async (context) => {
  const { root, configure, write, json, run } = fixture(context);
  write("one/index.mjs", formatted);
  write("one/nested/index.mjs", formatted);
  write("two/index.mjs", formatted);
  write("docs/guide.md", "# Guide\n");
  write("outside/index.mjs", unformatted);
  json("both.json", {});
  configure({
    lint: {
      passes: [
        { config: "lint.json", roots: ["one"] },
        { config: "extra.json", roots: ["two"] },
        { config: "both.json", roots: ["one", "two"] },
      ],
    },
    format: { config: "fmt.json", roots: ["docs", "one"] },
  });
  const paths = [".", "one", "one/nested", "one/index.mjs", "docs/guide.md"];
  const targets = selectTargets(root, await loadConfig(root), { mode: "check", paths });
  assert.deepEqual(targets, {
    lint: ["one/index.mjs", "one/nested/index.mjs", "two/index.mjs"],
    format: ["docs/guide.md", "one/index.mjs", "one/nested/index.mjs"],
    full: false,
  });
  for (const mode of ["check", "report"]) {
    const result = run([mode, "--json", "--", ...paths]);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.deepEqual(
      lintGate(result.stdout).passes?.map(({ id, checked }) => [id, checked]),
      [
        ["lint.json", 2],
        ["extra.json", 1],
        ["both.json", 3],
      ]
    );
  }
});

void test("fix still requires its explicit separator for directory operands", () => {
  assert.throws(() => parseCommand(["fix", "src"]), /Select explicit/u);
  assert.throws(() => parseCommand(["fix", "--"]), /Select explicit/u);
  assert.throws(() => parseCommand(["fix", "--scope", "selected", "--", "src"]), /named scope/u);
  assert.deepEqual(parseCommand(["fix", "--", ".", "src/index.mjs"]), {
    mode: "fix",
    paths: [".", "src/index.mjs"],
  });
});

void test("arguments can narrow the default fix script without accepting ambiguous selections", () => {
  assert.deepEqual(parseCommand(["fix", "--scope", "all", "--", "src"]), {
    mode: "fix",
    paths: ["src"],
  });
  assert.deepEqual(parseCommand(["fix", "--scope", "all", "--scope", "selected"]), {
    mode: "fix",
    scope: "selected",
    paths: [],
  });
  assert.throws(() => parseCommand(["fix", "--scope", "all", "--"]), /Select explicit/u);
  assert.throws(() => parseCommand(["fix", "--scope", "all", "src"]), /named scope/u);
});

void test("the generated fix command supports help and keeps literal paths after the separator", () => {
  assert.deepEqual(parseCommand(["fix", "--scope", "all", "--help"]), { mode: "help" });
  assert.deepEqual(parseCommand(["fix", "--scope", "all", "--", "--help"]), {
    mode: "fix",
    paths: ["--help"],
  });
});

void test("directory traversal skips symlink files, directories, and loops", (context) => {
  const { root, write, read, run } = fixture(context);
  const external = fixture(context);
  external.write("src/index.mjs", unformatted);
  write("src/folder/nested/index.mjs", unformatted);
  write("outside/index.mjs", unformatted);
  symlinkSync("../../outside", path.join(root, "src/folder/linked"), "dir");
  symlinkSync("../../outside/index.mjs", path.join(root, "src/folder/linked.mjs"));
  symlinkSync(".", path.join(root, "src/folder/loop"), "dir");
  symlinkSync(external.root, path.join(root, "src/folder/escaped"), "dir");
  symlinkSync(path.join(external.root, "src/index.mjs"), path.join(root, "src/folder/escaped.mjs"));
  symlinkSync("missing", path.join(root, "src/folder/broken"));
  const result = run(["fix", "--", "src/folder"]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(read("src/folder/nested/index.mjs"), formatted);
  assert.equal(read("outside/index.mjs"), unformatted);
  assert.equal(external.read("src/index.mjs"), unformatted);
});

void test("missing, empty, unsupported-only, and escaped directories fail before fixes", (context) => {
  const { root, write, read, run } = fixture(context);
  write("src/index.mjs", unformatted);
  mkdirSync(path.join(root, "src/empty"));
  write("src/unsupported/input.xyz", "not source\n");
  write("outside/index.mjs", unformatted);
  symlinkSync("../outside", path.join(root, "src/linked"), "dir");
  for (const selected of [
    "",
    "src/missing",
    "src/empty",
    "src/unsupported",
    "src/linked",
    "src/linked/index.mjs",
    "outside",
    "..",
    root,
  ]) {
    const result = run(["fix", "--", "src/index.mjs", selected]);
    assert.equal(result.status, 1, `${selected}: ${result.stdout} ${result.stderr}`);
    assert.equal(read("src/index.mjs"), unformatted, selected);
  }
});

void test("default directory selection prunes dependency, generated, and unmaintained directories before reading them", async (context) => {
  const { root, write } = fixture(context);
  rmSync(path.join(root, "code-quality.config.mjs"));
  const excluded = [
    "node_modules",
    ".git",
    "dist",
    "src/node_modules",
    "src/dist",
    "src/build",
    "src/coverage",
    "src/generated",
    "src/.next",
  ];
  for (const directory of excluded) {
    write(`${directory}/invalid.mjs`, "export const broken = ;\n");
  }
  const original = fs.readdirSync;

  const visited: string[] = [];

  const readDirectory = (
    directory: string,
    options: {
      withFileTypes: true;
    }
  ) => {
    const relative = path.relative(root, directory);
    assert.ok(!excluded.includes(relative), `Traversed excluded directory: ${relative}`);
    assert.notEqual(relative, "outside", "Traversed outside maintained roots");
    visited.push(relative);
    return original(directory, options);
  };
  context.mock.method(fs, "readdirSync", readDirectory);
  syncBuiltinESMExports();
  context.after(() => {
    context.mock.restoreAll();
    syncBuiltinESMExports();
  });
  const config = await loadConfig(root);
  const targets = selectTargets(root, config, { mode: "check", paths: ["."] });
  assert.ok(targets.lint.includes("src/index.mjs"));
  assert.equal(targets.full, false);
  assert.ok(visited.includes("src"));
  write("outside/invalid.mjs", "export const broken = ;\n");
  const maintained = selectTargets(
    root,
    { ...config, roots: ["src"] },
    { mode: "check", paths: ["."] }
  );
  assert.deepEqual(maintained, { lint: ["src/index.mjs"], format: ["src/index.mjs"], full: false });
});

void test("custom configurations retain maintained build and generated directories", async (context) => {
  const { root, json, write, read, run } = fixture(context);
  json("lint.json", { ignorePatterns: ["src/generated/**"] });
  for (const file of ["src/build/compile.mjs", "src/generated/schema.mjs"]) {
    write(file, unformatted);
  }
  write("src/node_modules/ignored.mjs", unformatted);
  write("src/.git/ignored.mjs", unformatted);
  const targets = selectTargets(root, await loadConfig(root), { mode: "fix", paths: ["src"] });
  assert.deepEqual(targets.lint, ["src/build/compile.mjs", "src/index.mjs"]);
  assert.deepEqual(targets.format, [
    "src/build/compile.mjs",
    "src/generated/schema.mjs",
    "src/index.mjs",
  ]);
  const result = run(["fix", "--", "src"]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(read("src/build/compile.mjs"), formatted);
  assert.equal(read("src/generated/schema.mjs"), formatted);
  assert.equal(read("src/node_modules/ignored.mjs"), unformatted);
  assert.equal(read("src/.git/ignored.mjs"), unformatted);
});

void test("directory targets honor each tool's ignore files and native extension associations", async (context) => {
  const { root, configure, json, write, read, run } = fixture(context);
  configure({
    lint: { config: "lint.json", ignorePath: "lint.ignore" },
    format: { config: "fmt.json", ignorePath: "fmt.ignore" },
  });
  json("lint.json", { ignorePatterns: ["src/folder/ignored.mjs", "src/folder/format-only.mjs"] });
  json("fmt.json", {
    ignorePatterns: ["src/folder/ignored.mjs", "src/folder/lint-only.mjs"],
    associations: [{ files: ["**/*.wxml"], language: "html" }],
  });
  write("lint.ignore", "src/folder/by-path.mjs\n");
  write("fmt.ignore", "src/folder/by-path.mjs\n");
  for (const name of ["both", "ignored", "format-only", "lint-only", "by-path"]) {
    write(`src/folder/${name}.mjs`, unformatted);
  }
  write("src/folder/template.wxml", "<div>hello</div>\n");
  write("src/folder/unsupported.xyz", "not source\n");
  const targets = selectTargets(root, await loadConfig(root), {
    mode: "fix",
    paths: ["src/folder"],
  });
  assert.deepEqual(targets, {
    lint: ["src/folder/both.mjs", "src/folder/lint-only.mjs"],
    format: ["src/folder/both.mjs", "src/folder/format-only.mjs", "src/folder/template.wxml"],
    full: false,
  });
  const result = run(["fix", "--", "src/folder"]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(read("src/folder/both.mjs"), formatted);
  assert.equal(read("src/folder/format-only.mjs"), formatted);
  for (const name of ["ignored", "lint-only", "by-path"]) {
    assert.equal(read(`src/folder/${name}.mjs`), unformatted);
  }
});

void test("directory checks use native default ignores without a quality configuration", (context) => {
  const { root, write, read, run } = fixture(context);
  rmSync(path.join(root, "code-quality.config.mjs"));
  write(".eslintignore", "src/ignored.mjs\n");
  write(".prettierignore", "src/ignored.mjs\n");
  write("src/ignored.mjs", unformatted);
  write("src/index.mjs", unformatted);
  const result = run(["fix", "--", "src"]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(read("src/index.mjs"), formatted);
  assert.equal(read("src/ignored.mjs"), unformatted);
});

void test("check and report reject empty, ignored-only, and unsupported-only directories", (context) => {
  const { root, json, write, run } = fixture(context);
  mkdirSync(path.join(root, "src/empty"));
  write("src/unsupported/input.xyz", "not source\n");
  write("src/ignored/index.mjs", unformatted);
  json("lint.json", { ignorePatterns: ["src/ignored/**"] });
  json("fmt.json", { ignorePatterns: ["src/ignored/**"] });
  for (const mode of ["check", "report", "fix"]) {
    for (const directory of ["src/empty", "src/unsupported", "src/ignored"]) {
      const result = run([mode, "--", directory]);
      assert.equal(result.status, 1, `${mode} ${directory}: ${result.stdout} ${result.stderr}`);
      assert.match(result.stderr, /No (?:maintained|supported) files matched directory/u);
    }
  }
});

void test("explicit unsupported or ignored files remain strict when also inside a selected directory", (context) => {
  const { write, read, json, run } = fixture(context);
  write("src/folder/index.mjs", unformatted);
  write("src/folder/unsupported.xyz", "not source\n");
  write("src/folder/ignored.mjs", unformatted);
  json("lint.json", { ignorePatterns: ["src/folder/ignored.mjs"] });
  json("fmt.json", { ignorePatterns: ["src/folder/ignored.mjs"] });
  for (const file of ["src/folder/unsupported.xyz", "src/folder/ignored.mjs"]) {
    const result = run(["fix", "--", "src/folder", file]);
    assert.equal(result.status, 1, result.stdout || result.stderr);
    assert.match(result.stderr, /Neither Oxlint nor Oxfmt checked/u);
    assert.equal(read("src/folder/index.mjs"), unformatted);
  }
});

void test("a later malformed directory blocks every write in a mixed selection", (context) => {
  const { write, read, run } = fixture(context);
  write("src/valid/index.mjs", unformatted);
  write("src/invalid/index.mjs", "export const broken = ;\n");
  const result = run(["fix", "--", "src/valid", "src/invalid"]);
  assert.equal(result.status, 1, result.stdout || result.stderr);
  assert.match(result.stderr, /src\/invalid\/index.mjs/u);
  assert.equal(read("src/valid/index.mjs"), unformatted);
});

void test("directory fixes still validate every configured lint pass after writing", (context) => {
  const { configure, json, write, read, run } = fixture(context);
  json("lint.json", { rules: { "no-debugger": "off" } });
  json("extra.json", { rules: { "no-debugger": "error" } });
  configure({ lint: { passes: [{ config: "lint.json" }, { config: "extra.json" }] } });
  write("src/folder/index.mjs", `${unformatted}debugger;\n`);
  const result = run(["fix", "--", "src/folder"]);
  assert.equal(result.status, 1, result.stdout || result.stderr);
  assert.match(result.stdout, /no-debugger/u);
  assert.equal(read("src/folder/index.mjs"), `${formatted}debugger;\n`);
});
