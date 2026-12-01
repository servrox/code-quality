import type { SpawnSyncReturns, SpawnSyncOptionsWithStringEncoding } from "node:child_process";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import type { Manifest } from "./manifest.mjs";
import { readJson } from "./manifest.mjs";

const wrapper = fileURLToPath(new URL("../check/tool-process.mjs", import.meta.url));
const packageName = z.object({ name: z.string() });

const packageVersion = z.object({
  version: z.string(),
  bin: z
    .union([
      z.string().transform((entry) => ({ entry })),
      z.record(z.string(), z.string()).transform((entries) => ({ entries })),
    ])
    .optional(),
});

const findAncestorManifest = (name: string, initial: string) => {
  let directory = initial;

  while (directory !== path.dirname(directory)) {
    const manifest = path.join(directory, "package.json");

    if (existsSync(manifest) && packageName.safeParse(readJson(manifest)).data?.name === name) {
      return manifest;
    }

    directory = path.dirname(directory);
  }

  throw new Error(`Could not locate installed manifest for ${name}`);
};

const findPackage = (name: string) => {
  try {
    return fileURLToPath(import.meta.resolve(`${name}/package.json`));
  } catch {
    return findAncestorManifest(name, path.dirname(fileURLToPath(import.meta.resolve(name))));
  }
};

export const installedTool = (name: string, version: string): string | undefined => {
  let file;

  try {
    file = findPackage(name);
  } catch (error) {
    throw new Error(`Install the ${name} peer (${version}).`, { cause: error });
  }

  const manifest = packageVersion.parse(readJson(file));

  if (manifest.version !== version) {
    throw new Error(`${name} installed at ${manifest.version}, expected ${version}`);
  }

  const { bin } = manifest;
  const entry = bin !== undefined && "entry" in bin ? bin.entry : bin?.entries[name];

  return entry === undefined ? undefined : path.resolve(path.dirname(file), entry);
};

const completed = (label: string, result: SpawnSyncReturns<string>) => {
  if (result.status === null) {
    throw result.error ?? new Error(`${label} terminated by ${result.signal ?? "unknown signal"}`);
  }

  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};

const spawnOptions: SpawnSyncOptionsWithStringEncoding = {
  encoding: "utf-8",
  maxBuffer: 128 * 1024 * 1024,
};

export const runTool = (
  cwd: string,
  name: string,
  entry: string | undefined,
  args: string[]
): ReturnType<typeof completed> => {
  if (entry === undefined || !existsSync(entry)) {
    throw new Error(`Missing installed executable for ${name}`);
  }

  return completed(
    name,
    spawnSync(process.execPath, [wrapper], {
      ...spawnOptions,
      cwd,
      input: JSON.stringify({ entry, args }),
    })
  );
};

export const runExtension = (
  cwd: string,
  name: string,
  manifest: Manifest
): ReturnType<typeof completed> => {
  if (process.env.CODE_QUALITY_RUN_EXTENSION === "1") {
    throw new Error("A quality extension must not recursively invoke the full suite.");
  }

  const executable = process.env.npm_execpath ?? manifest.packageManager?.split("@")[0] ?? "npm";
  const env = { ...process.env, CODE_QUALITY_RUN_EXTENSION: "1" };
  const entry = /\.[cm]?js$/u.test(executable) ? process.execPath : executable;
  const args = entry === process.execPath ? [executable, "run", name] : ["run", name];

  return completed(name, spawnSync(entry, args, { ...spawnOptions, cwd, env }));
};

export const toolError = (name: string, result: ReturnType<typeof completed>): Error => {
  const stderr = result.stderr.trim();
  const detail = stderr === "" ? result.stdout.trim() : stderr;

  return new Error(`${name} exited ${result.status}: ${detail.slice(0, 2400)}`);
};
