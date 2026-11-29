import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve("suite-project");
mkdirSync(path.join(root, "src"), { recursive: true });
const write = (name, contents) => writeFileSync(path.join(root, name), contents);
const writeJson = (name, value) => write(name, JSON.stringify(value, null, 2) + "\n");
writeJson("package.json", { name: "packed-suite-example", private: true, type: "module" });
write("src/main.mjs", `export function summarize(input) {
  const numbers = input.filter((item) => Number.isFinite(item));
  const total = numbers.reduce((sum, item) => sum + item, 0);
  const count = numbers.length;
  console.log("summary", total, count);
  return { total, count };
}
`);
writeJson(".oxfmtrc.json", { printWidth: 100 });
writeJson(".oxlintrc.json", { rules: { "no-debugger": "error" } });
writeJson("knip.json", { entry: "src/main.mjs", project: "src/**/*.mjs" });

const bin = fileURLToPath(new URL("quality/cli.mjs", import.meta.resolve("@servrox/code-quality/package.json")));
const result = spawnSync(process.execPath, [bin, "check", "--json"], {
  cwd: root,
  encoding: "utf-8",
  timeout: 20_000,
});
assert.ifError(result.error);
assert.equal(result.status, 0, result.stderr || result.stdout);
const report = JSON.parse(result.stdout);
assert.deepEqual(report.gates.map(({ name }) => name), ["lint", "format", "deadcode", "duplicates", "architecture"]);
assert.equal(report.complete, true);
console.log("All five checks pass from the packed CLI without Git or a quality config.");
