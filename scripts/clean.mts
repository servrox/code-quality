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
