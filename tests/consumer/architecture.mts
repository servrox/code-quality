import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { normalizeLint } from "@servrox/code-quality/baseline";
import createBoundaryConfig from "@servrox/code-quality/dependency-cruiser/create-boundary-config";
import manifest from "@servrox/code-quality/package.json" with { type: "json" };

import { gateNamed, parseReport } from "./report.mjs";

const root = path.resolve("boundary-project");
const modules = [
  { name: "orders", path: "src/orders", entrypoints: ["api.ts"], dependsOn: [] },
  { name: "checkout", path: "src/checkout", entrypoints: ["api.ts"], dependsOn: ["orders"] },
];
const write = (name: string, contents: string) => {
  const target = path.join(root, name);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, contents);
};
const writeJson = (name: string, contents: unknown) =>
  write(name, JSON.stringify(contents, null, 2) + "\n");

writeJson("package.json", {
  name: "packed-boundary-example",
  private: true,
  type: "module",
  scripts: { "quality:boundaries": "depcruise --config boundaries.cjs --output-type err-long src" },
  devDependencies: {
    "@servrox/code-quality": manifest.version,
    "dependency-cruiser": manifest.peerDependencies["dependency-cruiser"],
  },
});
writeJson("tsconfig.json", { compilerOptions: { verbatimModuleSyntax: true } });
write(
  "oxlint.config.mjs",
  `import core from "@servrox/code-quality/oxlint/core";
export default {
  extends: [core],
  overrides: [{ files: ["src/orders/api.ts"], rules: { "oxc/no-barrel-file": "off" } }],
};
`
);
write(
  "oxlint.policy.config.mjs",
  `import strict from "@servrox/code-quality/oxlint/strict";
import modularity from "@servrox/code-quality/oxlint/modularity";
import antiSlop from "@servrox/code-quality/oxlint/anti-slop";

export default {
  extends: [strict, modularity, antiSlop],
  overrides: [{
    files: ["src/orders/api.ts"],
    rules: {
      "unicorn-js/no-useless-re-export": "off",
      "modularity/no-reexports": "off",
      "modularity/no-pass-through-exports": "off",
    },
  }],
};
`
);
writeJson("oxfmt.json", { printWidth: 100 });
writeJson("knip.json", { entry: "src/checkout/api.ts", project: "src/**/*.ts" });
write(
  "runtime.cjs",
  `const createRuntimeConfig = require("@servrox/code-quality/dependency-cruiser/create-runtime-config");
const shared = createRuntimeConfig();
module.exports = { ...shared, options: { ...shared.options, tsConfig: { fileName: "tsconfig.json" } } };
`
);
write(
  "boundaries.cjs",
  `const createBoundaryConfig = require("@servrox/code-quality/dependency-cruiser/create-boundary-config");
const shared = createBoundaryConfig({ modules: ${JSON.stringify(modules)} });
module.exports = { ...shared, options: { ...shared.options, tsConfig: { fileName: "tsconfig.json" } } };
`
);
write(
  "code-quality.config.mjs",
  `export default ${JSON.stringify({
    roots: ["src"],
    lint: {
      passes: [
        { config: "oxlint.config.mjs", typeAware: true },
        { config: "oxlint.policy.config.mjs" },
      ],
    },
    format: { config: "oxfmt.json" },
    deadcode: { config: "knip.json" },
    duplicates: {},
    architecture: { config: "runtime.cjs" },
    extensions: ["quality:boundaries"],
  })};\n`
);
write(
  "src/orders/private.ts",
  `export const normalize = (value: string): string => {
  const parts = value.trim().split("-");
  const [prefix, ...suffix] = parts;
  const identifier = suffix.join("-");

  if (prefix.length < 2) {
    throw new TypeError("Order prefixes must contain at least two characters.");
  }

  const canonical = prefix.toUpperCase();
  const numeric = Number(identifier);

  if (Number.isNaN(numeric)) {
    throw new TypeError("Order identifiers must contain a numeric suffix.");
  }

  return \`\${canonical}-\${numeric.toString().padStart(6, "0")}\`;
};

export type OrderId = string;
`
);
write(
  "src/orders/api.ts",
  `import { normalize } from "./private.ts";

export const placeOrder = (id: string): string => normalize(id);

export type { OrderId } from "./private.ts";
`
);
mkdirSync(path.join(root, "src/checkout"), { recursive: true });
const config = createBoundaryConfig({ baseDir: root, modules });
assert.equal(config.options.baseDir, root);
assert.equal(config.options.tsPreCompilationDeps, true);
assert.ok(config.forbidden.every(({ name }) => name !== "no-runtime-cycles"));

const cli = fileURLToPath(
  new URL("quality/cli.mjs", import.meta.resolve("@servrox/code-quality/package.json"))
);
const formatter = fileURLToPath(new URL("../bin/oxfmt", import.meta.resolve("oxfmt")));
const check = (typeEntry: string) => {
  const typeImports =
    typeEntry === "api"
      ? 'import type { OrderId, OrderId as ResultId } from "../orders/api.ts";'
      : 'import type { OrderId as ResultId } from "../orders/api.ts";\n' +
        'import type { OrderId } from "../orders/private.ts";';
  write(
    "src/checkout/api.ts",
    `${typeImports}

import { placeOrder } from "../orders/api.ts";

interface Receipt { id: ResultId; status: "confirmed" }

export const checkout = (id: OrderId): Receipt => ({
  id: placeOrder(id),
  status: "confirmed",
});
`
  );
  const formatted = spawnSync(
    process.execPath,
    [formatter, "--config", "oxfmt.json", "--write", "src"],
    {
      cwd: root,
      encoding: "utf-8",
      timeout: 15_000,
    }
  );
  assert.ifError(formatted.error);
  assert.equal(formatted.status, 0, formatted.stderr || formatted.stdout);
  const result = spawnSync(process.execPath, [cli, "check", "--json"], {
    cwd: root,
    encoding: "utf-8",
    timeout: 30_000,
    maxBuffer: 5 * 1024 * 1024,
  });
  assert.ifError(result.error);
  const report = parseReport(result.stdout);
  assert.equal(report.complete, typeEntry === "api", result.stderr || result.stdout);
  assert.ok(
    report.gates
      .filter(({ name }) => !name.startsWith("extension:"))
      .every(({ status }) => status === "passed"),
    result.stdout
  );
  const lint = gateNamed(report, "lint");
  assert.deepEqual(
    lint.passes.map(({ id }) => id),
    ["oxlint.config.mjs", "oxlint.policy.config.mjs"]
  );
  assert.ok(
    lint.passes.every(({ checked }) => checked > 0),
    JSON.stringify(lint)
  );
  const boundary = gateNamed(report, "extension:quality:boundaries");
  const runtime = gateNamed(report, "architecture");
  assert.equal(runtime.status, "passed", JSON.stringify(runtime));
  return { result, boundary };
};

const privateType = check("private");
assert.equal(privateType.result.status, 1, privateType.result.stdout);
assert.equal(privateType.boundary.status, "failed", JSON.stringify(privateType.boundary));
assert.match(
  privateType.boundary.stdout + privateType.boundary.stderr,
  /no-private-imports-orders/u
);

const publicType = check("api");
assert.equal(publicType.result.status, 0, publicType.result.stderr || publicType.result.stdout);
assert.equal(publicType.boundary.status, "passed", JSON.stringify(publicType.boundary));

const forwardingRules = ["no-reexports", "no-pass-through-exports"];
const unapproved = "src/orders/unapproved.ts";
write(
  unapproved,
  `import { normalize } from "./private.ts";

export const forward = (id: string): string => normalize(id);

export type { OrderId } from "./private.ts";
`
);
try {
  const oxlint = fileURLToPath(new URL("../bin/oxlint", import.meta.resolve("oxlint")));
  const result = spawnSync(
    process.execPath,
    [oxlint, "--config", "oxlint.policy.config.mjs", "--format=json", unapproved],
    { cwd: root, encoding: "utf-8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stderr || result.stdout);
  const findings = normalizeLint(JSON.parse(result.stdout));
  for (const rule of forwardingRules) {
    assert.ok(
      findings.some(({ rule: name }) => name === "modularity(" + rule + ")"),
      result.stdout
    );
  }
  console.log("Installed deep-module facade exceptions stay exact-file scoped.");
} finally {
  rmSync(path.join(root, unapproved));
}
console.log(
  "Packed boundaries and both lint passes allow the public facade and block private type imports."
);
