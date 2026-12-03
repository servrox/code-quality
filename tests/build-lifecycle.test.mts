import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import manifest from "../package.json" with { type: "json" };

const repository = fileURLToPath(new URL("../", import.meta.url));

const exportFiles = z.union([
  z.string(),
  z
    .object({ default: z.string(), types: z.string() })
    .transform(({ default: entry, types }) => [entry, types]),
]);

const packArchive = z.object({ files: z.array(z.object({ path: z.string() })) });
const packResult = z.union([
  z.tuple([packArchive]).transform(([archive]) => archive),
  z.object({ [manifest.name]: packArchive }).transform((archives) => archives[manifest.name]),
]);

const entrypoints = [
  ...Object.values(manifest.bin),
  ...Object.values(manifest.exports).flatMap((entry) => exportFiles.parse(entry)),
];

const staleOutputs = [
  "quality/obsolete.mjs",
  "dependency-cruiser/obsolete.cjs",
  "scripts/obsolete.mjs",
  "tests/obsolete.test.mjs",
  "obsolete.config.mjs",
];

const fixture = (context: TestContext) => {
  const temporary = mkdtempSync(path.join(tmpdir(), "quality-build-lifecycle-"));
  context.after(() => {
    rmSync(temporary, { recursive: true, force: true });
  });
  const directory = path.join(temporary, "source checkout");
  cpSync(repository, directory, {
    recursive: true,
    filter: (entry) =>
      ![".git", "node_modules"].includes(path.basename(entry)) && !/\.[cm]js$/u.test(entry),
  });
  symlinkSync(path.join(repository, "node_modules"), path.join(directory, "node_modules"), "dir");
  const bin = path.join(temporary, "bin");
  mkdirSync(bin);

  const npm = (process.env.PATH ?? "")
    .split(path.delimiter)
    .map((entry) => path.join(entry, "npm"))
    .find((entry) => existsSync(entry));

  assert.ok(npm !== undefined, "The lifecycle regression requires the npm bundled with Node.js.");
  symlinkSync(process.execPath, path.join(bin, "node"));
  symlinkSync(realpathSync(npm), path.join(bin, "npm"));
  symlinkSync("/bin/sh", path.join(bin, "sh"));

  const env = {
    ...process.env,
    PATH: bin,
    npm_config_ignore_scripts: "false",
    npm_config_offline: "true",
    npm_config_cache: path.join(temporary, "cache"),
    npm_config_update_notifier: "false",
  };

  const unavailable = spawnSync("pnpm", ["--version"], { env });
  assert.ok(unavailable.error && "code" in unavailable.error);
  assert.equal(unavailable.error.code, "ENOENT");

  return { directory, env, temporary };
};

const runNpm = (directory: string, env: NodeJS.ProcessEnv, args: string[]) => {
  const result = spawnSync("npm", args, {
    cwd: directory,
    env,
    encoding: "utf-8",
    timeout: 60_000,
  });

  assert.ifError(result.error);

  return { status: result.status, stdout: result.stdout, output: result.stdout + result.stderr };
};

const checkEntrypoints = (directory: string, env: NodeJS.ProcessEnv) => {
  for (const entrypoint of entrypoints) {
    assert.ok(
      existsSync(path.join(directory, entrypoint)),
      `Missing package entrypoint: ${entrypoint}`
    );
  }

  for (const output of staleOutputs) {
    assert.equal(
      existsSync(path.join(directory, output)),
      false,
      `Stale output survived: ${output}`
    );
  }

  const cli = spawnSync(process.execPath, [manifest.bin["code-quality"], "--help"], {
    cwd: directory,
    env,
    encoding: "utf-8",
    timeout: 15_000,
  });

  assert.ifError(cli.error);
  assert.equal(cli.status, 0, cli.stdout + cli.stderr);
  assert.match(cli.stdout, /code-quality/u);
};

for (const lifecycle of ["build", "prepare", "prepack"]) {
  void test(
    `npm ${lifecycle} bootstraps source without pnpm or generated JavaScript`,
    {
      skip: process.platform === "win32",
    },
    (context) => {
      const { directory, env, temporary } = fixture(context);
      assert.equal(existsSync(path.join(directory, manifest.bin["code-quality"])), false);

      for (const output of staleOutputs) {
        writeFileSync(path.join(directory, output), "throw new Error('stale output');\n");
      }

      const args =
        lifecycle === "prepack"
          ? ["pack", "--json", "--pack-destination", temporary]
          : ["run", lifecycle];

      const result = runNpm(directory, env, args);
      assert.equal(result.status, 0, result.output);
      checkEntrypoints(directory, env);

      if (lifecycle === "prepack") {
        const packed = packResult.parse(JSON.parse(result.stdout));

        const files = new Set(packed.files.map((file) => file.path));

        for (const entrypoint of entrypoints) {
          assert.ok(files.has(entrypoint.replace(/^\.\//u, "")), `Archive omitted: ${entrypoint}`);
        }
      }
    }
  );
}

void test(
  "a failed native compile removes old outputs and fails the build lifecycle",
  {
    skip: process.platform === "win32",
  },
  (context) => {
    const { directory, env } = fixture(context);
    writeFileSync(
      path.join(directory, "src/build-error.mts"),
      'export const value: number = "invalid";\n'
    );
    writeFileSync(
      path.join(directory, manifest.bin["code-quality"]),
      "throw new Error('old build');\n"
    );
    const result = runNpm(directory, env, ["run", "build"]);
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.output, /build-error\.mts.*TS2322/u);
    assert.equal(existsSync(path.join(directory, manifest.bin["code-quality"])), false);
  }
);
