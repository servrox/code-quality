import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";

import { coverageFixture } from "./typescript-coverage-fixture.mjs";

const source = "export const value = 1;\n";

void test("inherited resolution tracing cannot contaminate native project membership", (context) => {
  const { coverage, root } = coverageFixture(context, {
    "tsconfig.json": {
      extends: "./configs/base.json",
      include: ["src"],
      exclude: ["shared"],
    },
    "configs/base.json": { compilerOptions: { traceResolution: true } },
    "src/index.ts":
      'import { value } from "../shared/value.js";\nexport const doubled = value * 2;\n',
    "shared/value.ts": source,
    "shared/outside.ts": source,
  });

  const before = readdirSync(root, { recursive: true, encoding: "utf-8" }).toSorted((left, right) =>
    left.localeCompare(right)
  );

  assert.deepEqual(coverage({ roots: ["src", "shared"] }), [
    "Type-aware lint includes shared/outside.ts, which is outside tsconfig.json.",
  ]);
  assert.deepEqual(
    readdirSync(root, { recursive: true, encoding: "utf-8" }).toSorted((left, right) =>
      left.localeCompare(right)
    ),
    before
  );
});
