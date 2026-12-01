import { defineConfig } from "oxlint";

import { coreCompatibility } from "./oxlint/anti-slop.mjs";
import core from "./oxlint/core.mjs";

export default defineConfig({
  extends: [core, coreCompatibility],
  env: { node: true, browser: false },
  overrides: [
    {
      // This factory retains its published CommonJS entrypoint and resolves its own directory.
      files: ["dependency-cruiser/create-runtime-config.cts"],
      rules: { "unicorn/prefer-module": "off" },
    },
  ],
  ignorePatterns: [
    ...(core.ignorePatterns ?? []),
    "tests/consumer/**",
    "docs/**",
    "**/*.mjs",
    "**/*.cjs",
  ],
  options: { typeAware: true, denyWarnings: true, reportUnusedDisableDirectives: "error" },
});
