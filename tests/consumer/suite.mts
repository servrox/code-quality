import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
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
write(
  "src/main.mjs",
  `export function summarize(input) {
  const numbers = input.filter((item) => Number.isFinite(item));
  const total = numbers.reduce((sum, item) => sum + item, 0);
  const count = numbers.length;
  console.log("summary", total, count);
  return { total, count };
}
`
);
write("node_modules/vendor/index.js", "const unused={value:1};\n");
writeJson("knip.json", { entry: "src/main.mjs", project: "src/**/*.mjs" });

const bin = fileURLToPath(
  new URL("quality/cli.mjs", import.meta.resolve("@servrox/code-quality/package.json"))
);
const result = spawnSync(process.execPath, [bin, "check", "--json"], {
  cwd: root,
  encoding: "utf-8",
  timeout: 20_000,
});
assert.ifError(result.error);
assert.equal(result.status, 0, result.stderr || result.stdout);
const report = parseReport(result.stdout);
assert.deepEqual(
  report.gates.map(({ name }) => name),
  ["lint", "format", "deadcode", "duplicates", "architecture"]
);
assert.equal(report.complete, true);

write("src/main.mjs", "console.log( { value: 1 } );\n");
const unformatted = spawnSync(process.execPath, [bin, "check", "--json", "--", "src/main.mjs"], {
  cwd: root,
  encoding: "utf-8",
  timeout: 20_000,
});
assert.ifError(unformatted.error);
assert.equal(unformatted.status, 1, unformatted.stderr || unformatted.stdout);
const format = gateNamed(parseReport(unformatted.stdout), "format");
assert.equal(format.status, "failed", JSON.stringify(format));
assert.deepEqual(
  format.findings.map(({ file }) => file),
  ["src/main.mjs"]
);
console.log("Packed CLI uses default scope and reports formatting findings without a config.");
