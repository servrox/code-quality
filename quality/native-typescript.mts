import type { SpawnSyncReturns } from "node:child_process";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import pkg from "../package.json" with { type: "json" };

const compilerPackage = z.object({
  name: z.literal("typescript"),
  version: z.literal(pkg.dependencies.typescript),
  bin: z.object({ tsc: z.string() }),
});

const configuration = z.object({
  references: z.array(z.object({ path: z.string() })).default([]),
});

interface TypeScriptProject {
  files: string[];
  references: string[];
}

// Keep inspection finite, machine-readable and free of compiler output files.
// Native path options use the literal "null" to clear inherited trace/profile paths.
const inspectionOptions = [
  "--pretty",
  "false",
  "--locale",
  "en",
  "--noEmit",
  "--watch",
  "false",
  "--quiet",
  "false",
  "--listFiles",
  "false",
  "--explainFiles",
  "false",
  "--listEmittedFiles",
  "false",
  "--diagnostics",
  "false",
  "--extendedDiagnostics",
  "false",
  "--traceResolution",
  "false",
  "--generateTrace",
  "null",
  "--generateCpuProfile",
  "null",
];

const runCompiler = (entry: string, cwd: string | undefined, args: string[]) =>
  spawnSync(process.execPath, [entry, ...args], {
    cwd,
    encoding: "utf-8",
    maxBuffer: 128 * 1024 * 1024,
    timeout: 60_000,
  });

const compilerError = (result: SpawnSyncReturns<string>) => {
  const diagnostics = (result.stdout ?? "")
    .split(/\r?\n/u)
    .filter((line) => !path.isAbsolute(line) || /error TS\d+:/u.test(line))
    .join("\n");

  const detail = [result.error?.message, result.stderr, diagnostics].filter(Boolean).join("\n");

  const outcome =
    result.signal === null ? `exited ${result.status}` : `terminated by ${result.signal}`;

  return new Error(`TypeScript ${outcome}: ${detail.trim().slice(0, 2400)}`);
};

/** Resolve and validate the package-owned native compiler only when coverage needs it. */
export const loadTypeScript = (): string => {
  try {
    const file = fileURLToPath(import.meta.resolve("typescript/package.json"));
    const manifest = compilerPackage.parse(JSON.parse(readFileSync(file, "utf-8")));
    const entry = path.resolve(path.dirname(file), manifest.bin.tsc);
    const result = runCompiler(entry, undefined, ["--version"]);

    if (
      result.error !== undefined ||
      result.status !== 0 ||
      result.stderr.trim() !== "" ||
      result.stdout.trim() !== `Version ${pkg.dependencies.typescript}`
    ) {
      throw compilerError(result);
    }

    return entry;
  } catch (error) {
    throw new Error(
      `Could not load ${pkg.name}'s internal TypeScript ${pkg.dependencies.typescript} compiler. Reinstall ${pkg.name} including optional dependencies.`,
      { cause: error }
    );
  }
};

const inspect = (entry: string, configFile: string, mode: string) => {
  const result = runCompiler(entry, path.dirname(configFile), [
    "--project",
    configFile,
    ...inspectionOptions,
    mode,
  ]);

  if (result.error !== undefined || result.status === null) {
    throw compilerError(result);
  }

  return result;
};

const programFiles = (result: SpawnSyncReturns<string>) => {
  const lines = result.stdout.split(/\r?\n/u).filter((line) => line !== "");

  // Only an exclusively empty-project diagnostic is safe to treat as zero members.
  if (
    result.status === 1 &&
    result.stderr.trim() === "" &&
    lines.length > 0 &&
    lines.every((line) => /^(?:.*\(\d+,\d+\): )?error TS(?:18002|18003): /u.test(line))
  ) {
    return [];
  }

  if (result.status !== 0 || result.stderr.trim() !== "") {
    throw compilerError(result);
  }

  if (!lines.every((line) => path.isAbsolute(line))) {
    throw new Error(`Unexpected TypeScript file listing: ${result.stdout.slice(0, 2400)}`);
  }

  return lines;
};

export const readTypeScriptProject = (entry: string, configFile: string): TypeScriptProject => {
  // showConfig alone silently tolerates malformed configs and invalid options in TS7.
  const files = programFiles(inspect(entry, configFile, "--listFilesOnly"));
  const result = inspect(entry, configFile, "--showConfig");

  if (result.status !== 0 || result.stderr.trim() !== "") {
    throw compilerError(result);
  }

  const { references } = configuration.parse(JSON.parse(result.stdout));

  return {
    files,
    references: references.map((reference) =>
      path.resolve(path.dirname(configFile), reference.path)
    ),
  };
};
