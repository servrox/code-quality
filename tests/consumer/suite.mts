import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { gateNamed, parseReport } from "./report.mjs";

const root = path.resolve("suite-project");
mkdirSync(path.join(root, "src"), { recursive: true });
mkdirSync(path.join(root, "node_modules/vendor"), { recursive: true });
const write = (name: string, contents: string) => writeFileSync(path.join(root, name), contents);
const writeJson = (name: string, value: unknown) =>
  write(name, JSON.stringify(value, null, 2) + "\n");
writeJson("package.json", { name: "packed-suite-example", private: true, type: "module" });
const formatted = `export function summarize(input) {
  const numbers = input.filter((item) => Number.isFinite(item));
  const total = numbers.reduce((sum, item) => sum + item, 0);
  const count = numbers.length;
  console.log("summary", total, count);
  return { total, count };
}
`;
write("src/main.mjs", formatted);
write("node_modules/vendor/index.js", "const unused={value:1};\n");
writeJson("knip.json", { entry: "src/main.mjs", project: "src/**/*.mjs" });

const bin = fileURLToPath(
  new URL("quality/cli.mjs", import.meta.resolve("@servrox/code-quality/package.json"))
);
const run = (command: string, args: string[]) => {
  const result = spawnSync(command, args, { cwd: root, encoding: "utf-8", timeout: 20_000 });
  assert.ifError(result.error);
  return result;
};
const result = run(process.execPath, [bin, "check", "--json"]);
assert.equal(result.status, 0, result.stderr || result.stdout);
const report = parseReport(result.stdout);
assert.deepEqual(
  report.gates.map(({ name }) => name),
  ["lint", "format", "deadcode", "duplicates", "architecture"]
);
assert.equal(report.complete, true);

write("src/main.mjs", formatted.replace("const total = ", "const total="));
const unformatted = run(process.execPath, [bin, "check", "--json", "--", "src/main.mjs"]);
assert.equal(unformatted.status, 1, unformatted.stderr || unformatted.stdout);
const format = gateNamed(parseReport(unformatted.stdout), "format");
assert.equal(format.status, "failed", JSON.stringify(format));
assert.deepEqual(
  format.findings.map(({ file }) => file),
  ["src/main.mjs"]
);

const setup = run(process.execPath, [bin, "setup", "--apply"]);
assert.equal(setup.status, 0, setup.stderr || setup.stdout);
write(".gitignore", "node_modules/\n");
const git = run("git", ["init", "--quiet"]);
assert.equal(git.status, 0, git.stderr || git.stdout);
const manager = process.env.npm_execpath;
assert.ok(manager, "Run the consumer test through pnpm.");

const help = run(manager, ["run", "quality:fix", "--help"]);
assert.equal(help.status, 0, help.stdout + help.stderr);
assert.match(help.stdout, /Usage: code-quality/u);

for (const script of [
  "quality:fix",
  "quality:check",
  "quality:check:changed",
  "quality:report",
  "quality:doctor",
]) {
  const command = run(manager, ["run", script]);
  assert.equal(command.status, 0, `${script}: ${command.stdout}${command.stderr}`);
}
assert.equal(readFileSync(path.join(root, "src/main.mjs"), "utf-8"), formatted);

console.log("Packed CLI runs all generated quality scripts and fixes formatting without a config.");
