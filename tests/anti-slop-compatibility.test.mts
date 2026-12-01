import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import antiSlop, { coreCompatibility } from "../oxlint/anti-slop.mjs";
import { normalizeLint } from "../src/baseline.mjs";

const oxlint = fileURLToPath(new URL("../bin/oxlint", import.meta.resolve("oxlint")));
const source = `interface Context { prefix: string; }

type Handler = (this: Context, value: string) => string;

export class Dispatcher {
  readonly prefix = "example";

  invoke(handler: Handler, value: string): string {
    return handler.apply(this, [value]);
  }
}
`;

const lint = (cwd: string, configuration: string) => {
  const result = spawnSync(
    process.execPath,
    [oxlint, "--config", `${configuration}.mjs`, "--format=json", "adapter.ts"],
    { cwd, encoding: "utf-8", timeout: 15_000 }
  );
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.ok(result.status === 0 || result.status === 1, result.stderr);
  return normalizeLint(JSON.parse(result.stdout));
};

void test("split-pass compatibility stays aligned with the pinned Anti-Slop overrides", () => {
  const upstreamRules = new Map(Object.entries(antiSlop.rules));
  for (const [rule, severity] of Object.entries(coreCompatibility.rules)) {
    assert.equal(upstreamRules.get(rule), severity, rule);
  }
  assert.deepEqual(Object.keys(coreCompatibility), ["rules"]);
});

void test("combined and compatible split passes accept apply and retain the Anti-Slop guard", (context) => {
  const cwd = mkdtempSync(path.join(tmpdir(), "quality-anti-slop-"));
  context.after(() => {
    rmSync(cwd, { force: true, recursive: true });
  });
  const presets = ["core", "strict", "modularity", "anti-slop"];
  const imports = presets.map(
    (preset, index) =>
      `import preset${index} from ${JSON.stringify(new URL(`../oxlint/${preset}.mjs`, import.meta.url).href)};`
  );
  imports.push(
    `import { coreCompatibility } from ${JSON.stringify(new URL("../oxlint/anti-slop.mjs", import.meta.url).href)};`
  );
  for (const [name, settings] of Object.entries({
    combined: "extends: [preset0, preset1, preset2, preset3]",
    core: "extends: [preset0]",
    compatible: "extends: [preset0, coreCompatibility]",
    policy: 'categories: { correctness: "off" }, extends: [preset1, preset2, preset3]',
  })) {
    writeFileSync(
      path.join(cwd, `${name}.mjs`),
      `${imports.join("\n")}\nexport default { ${settings} };\n`
    );
  }
  writeFileSync(path.join(cwd, "adapter.ts"), source);
  assert.ok(lint(cwd, "core").some(({ rule }) => rule === "unicorn(prefer-reflect-apply)"));
  for (const configuration of ["combined", "compatible", "policy"]) {
    assert.deepEqual(lint(cwd, configuration), [], configuration);
  }
  writeFileSync(
    path.join(cwd, "adapter.ts"),
    source.replace("handler.apply(this, [value])", "Reflect.apply(handler, this, [value])")
  );
  for (const configuration of ["combined", "policy"]) {
    assert.ok(lint(cwd, configuration).some(({ rule }) => rule === "anti-slop(no-reflect-apply)"));
  }
});
