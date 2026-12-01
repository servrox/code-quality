import { spawnSync } from "node:child_process";
import { globSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

// Clear stale outputs as well as current ones before rebuilding the npm artifact.
// Source modules use .mts/.cts; only the compiler writes these JavaScript paths.
const outputs = globSync(
  [
    "{check,quality,src,oxlint,oxfmt,dependency-cruiser,jscpd,scripts,tests}/**/*.{mjs,cjs}",
    "*.config.mjs",
  ],
  { cwd: root, exclude: ["**/node_modules/**"] }
);

for (const output of outputs) {
  rmSync(new URL(output, new URL("../", import.meta.url)));
}

// Let TypeScript's official launcher select the installed native compiler.
const compiler = fileURLToPath(new URL("bin/tsc", import.meta.resolve("typescript/package.json")));

const result = spawnSync(process.execPath, [compiler, "--project", "tsconfig.build.json"], {
  cwd: root,
  stdio: "inherit",
});

if (result.error) {
  throw result.error;
}

process.exitCode = result.status ?? 1;
