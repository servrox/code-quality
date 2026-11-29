import { defineConfig } from "oxfmt";

import shared from "./oxfmt/core.mjs";

export default defineConfig({
  ...shared,
  ignorePatterns: [
    ...(shared.ignorePatterns ?? []),
    // Release Please generates the root changelog.
    "/CHANGELOG.md",
    "pnpm-lock.yaml",
    "tests/consumer/**",
  ],
});
