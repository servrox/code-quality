import assert from "node:assert/strict";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { test } from "node:test";

import { z } from "zod";

import pkg from "../package.json" with { type: "json" };
import { scripts, setup } from "../quality/setup.mjs";

const provider = "@servrox/code-quality";
const peerDependencies = { jscpd: "5.4.3", knip: "6.48.0", oxlint: "1.93.0" };

const fixture = (context: TestContext, manifest: object) => {
  const root = mkdtempSync(path.join(tmpdir(), "code-quality-setup-"));
  context.after(() => {
    rmSync(root, { recursive: true });
  });
  const file = path.join(root, "package.json");
  const source = `${JSON.stringify(manifest, null, "\t").replaceAll("\n", "\r\n")}\r\n`;
  writeFileSync(file, source);

  return { root, file, source };
};

void test("preview, apply and repeat preserve the manifest and use the standard root scripts", (t) => {
  const manifest = {
    name: "example",
    private: true,
    packageManager: "pnpm@12.16.1",
    dependencies: { oxlint: "1.93.0" },
    scripts: { custom: "node local.mjs" },
    devDependencies: { [provider]: "0.2.0", typescript: "6.0.3" },
  };

  const { root, file, source } = fixture(t, manifest);
  const lockfile = path.join(root, "pnpm-lock.yaml");
  writeFileSync(lockfile, "frozen\n");
  chmodSync(file, 0o640);

  const preview = setup(root, { peerDependencies }, manifest);
  assert.equal(preview.scripts["quality:fix"], "code-quality fix --scope all");
  assert.deepEqual(preview, {
    changed: true,
    applied: false,
    scripts,
    devDependencies: { [provider]: "latest", jscpd: "5.4.3", knip: "6.48.0" },
  });
  assert.equal(readFileSync(file, "utf-8"), source);
  assert.deepEqual(setup(root, { apply: true, peerDependencies }, manifest), {
    ...preview,
    applied: true,
  });

  const updated = readFileSync(file, "utf-8");
  assert.match(updated, /^\{\r\n\t"name"/u);
  assert.equal(statSync(file).mode.toString(8).slice(-3), "640");
  assert.equal(readFileSync(lockfile, "utf-8"), "frozen\n");
  const current = z.looseObject({}).parse(JSON.parse(updated));
  assert.deepEqual(current, {
    ...manifest,
    scripts: { ...manifest.scripts, ...scripts },
    devDependencies: { ...manifest.devDependencies, ...preview.devDependencies },
  });
  assert.deepEqual(setup(root, { apply: true, peerDependencies }, current), {
    changed: false,
    applied: false,
    scripts: {},
    devDependencies: {},
  });
  assert.equal(readFileSync(file, "utf-8"), updated);
});

void test("migrates only the previous standard fix script", (t) => {
  const manifest = {
    scripts: { ...scripts, "quality:fix": "code-quality fix" },
    devDependencies: { ...peerDependencies, [provider]: "latest" },
  };
  const { root, file, source } = fixture(t, manifest);
  const preview = setup(root, { peerDependencies }, manifest);
  assert.deepEqual(preview, {
    changed: true,
    applied: false,
    scripts: { "quality:fix": "code-quality fix --scope all" },
    devDependencies: {},
  });
  assert.equal(readFileSync(file, "utf-8"), source);
  assert.deepEqual(setup(root, { apply: true, peerDependencies }, manifest), {
    ...preview,
    applied: true,
  });
  const current = z.looseObject({}).parse(JSON.parse(readFileSync(file, "utf-8")));
  assert.equal(setup(root, { apply: true, peerDependencies }, current).changed, false);

  const customized = {
    ...manifest,
    scripts: { ...manifest.scripts, "quality:fix": "code-quality fix --scope tooling" },
  };
  const custom = fixture(t, customized);
  assert.throws(
    () => setup(custom.root, { apply: true, peerDependencies }, customized),
    /scripts\.quality:fix/u
  );
  assert.equal(readFileSync(custom.file, "utf-8"), custom.source);
});

void test("reports all existing conflicting scripts and incompatible tool declarations before writing", (t) => {
  const manifest = {
    scripts: { "quality:check": "node scripts/quality.mjs" },
    dependencies: { oxlint: "2.0.0" },
    optionalDependencies: { knip: "6.48.0" },
  };

  const { root, file, source } = fixture(t, manifest);
  assert.throws(
    () => setup(root, { apply: true, peerDependencies }, manifest),
    /(?=.*scripts\.quality:check)(?=.*dependencies\.oxlint)(?=.*optionalDependencies\.knip)/su
  );
  assert.equal(readFileSync(file, "utf-8"), source);
});

void test("refuses a stale manifest or a linked package.json", (t) => {
  const manifest = { name: "example" };
  const { root, file } = fixture(t, manifest);
  const concurrent = JSON.stringify({ name: "someone-else" });
  writeFileSync(file, concurrent);
  assert.throws(() => setup(root, { apply: true, peerDependencies }, manifest), /changed/u);
  assert.equal(readFileSync(file, "utf-8"), concurrent);

  const linked = fixture(t, manifest);
  const target = path.join(linked.root, "target.json");
  writeFileSync(target, linked.source);
  unlinkSync(linked.file);
  symlinkSync(target, linked.file);
  assert.throws(
    () => setup(linked.root, { apply: true, peerDependencies }, manifest),
    /regular file/u
  );
  assert.equal(readFileSync(target, "utf-8"), linked.source);
});

void test("setup preserves a repository's pinned TypeScript 7 compiler", (t) => {
  const manifest = {
    name: "native-typescript-consumer",
    scripts: { typecheck: "tsc --noEmit" },
    devDependencies: { typescript: "7.0.2" },
  };
  const { root, file } = fixture(t, manifest);
  const result = setup(root, { apply: true, peerDependencies: pkg.peerDependencies }, manifest);
  const current = z.looseObject({}).parse(JSON.parse(readFileSync(file, "utf-8")));

  assert.equal(result.devDependencies.typescript, undefined);
  assert.deepEqual(current.devDependencies, {
    ...manifest.devDependencies,
    ...result.devDependencies,
  });
  assert.deepEqual(current.scripts, { ...manifest.scripts, ...result.scripts });
});

void test("setup does not choose a TypeScript compiler for a JavaScript repository", (t) => {
  const manifest = { name: "javascript-consumer" };
  const { root } = fixture(t, manifest);
  const result = setup(root, { peerDependencies: pkg.peerDependencies }, manifest);

  assert.equal(result.devDependencies.typescript, undefined);
});
