import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve("lint-passes-project");
for (const directory of ["first", "second"]) {
  mkdirSync(path.join(root, directory), { recursive: true });
}
const write = (name, value) => writeFileSync(path.join(root, name), value);
const json = (name, value) => write(name, JSON.stringify(value) + "\n");
const exception = { owner: "package-test", reason: "This fixture tests selected lint and format only.", revisit: "next test change" };
json("package.json", { name: "packed-lint-passes", private: true, type: "module" });
json("first.json", { categories: { correctness: "off" }, rules: { "no-debugger": "error" } });
json("second.json", { categories: { correctness: "off" }, rules: { "prefer-const": "error" } });
json("oxfmt.json", { printWidth: 100 });
write("first/source.mjs", "debugger;\n");
write("second/source.mjs", "let value = 1;\nconsole.log(value);\n");
write("code-quality.config.mjs", `export default ${JSON.stringify({
  roots: ["first", "second"],
  lint: { passes: [
    { config: "first.json", roots: ["first"] },
    { config: "second.json", roots: ["second"] },
  ] },
  format: { config: "oxfmt.json" },
  deadcode: { exception }, duplicates: { exception }, architecture: { exception },
  scopes: { both: ["first/*.mjs", "second/*.mjs"], second: ["second/*.mjs"] },
})};\n`);

const cli = fileURLToPath(new URL("quality/cli.mjs", import.meta.resolve("@servrox/code-quality/package.json")));
const run = (...args) => {
  const jsonArgs = args[0] === "fix" ? [] : ["--json"];
  const result = spawnSync(process.execPath, [cli, ...args, ...jsonArgs], {
    cwd: root, encoding: "utf-8", timeout: 30_000,
  });
  assert.ifError(result.error);
  assert.equal(result.stderr, "", result.stderr);
  return { ...result, report: args[0] === "fix" ? undefined : JSON.parse(result.stdout) };
};

const report = run("report", "--scope", "both");
assert.equal(report.status, 0, report.stdout);
const findings = report.report.gates.find(({ name }) => name === "lint").findings;
assert.ok(findings.some(({ rule }) => rule.includes("no-debugger")), report.stdout);
assert.ok(findings.some(({ rule }) => rule.includes("prefer-const")), report.stdout);
assert.equal(run("check", "--scope", "both").status, 1);

const firstBefore = readFileSync(path.join(root, "first/source.mjs"), "utf-8");
const fixed = run("fix", "--scope", "second");
assert.equal(fixed.status, 0, fixed.stdout);
assert.match(readFileSync(path.join(root, "second/source.mjs"), "utf-8"), /^const value = 1;/u);
assert.equal(readFileSync(path.join(root, "first/source.mjs"), "utf-8"), firstBefore);
assert.equal(run("check", "--scope", "both").status, 1);
console.log("Packed multi-pass report/check/fix include every pass and preserve files outside the named scope.");
