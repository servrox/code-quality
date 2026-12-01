import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const binary = fileURLToPath(
  new URL("../../bin/dependency-cruiser.mjs", import.meta.resolve("dependency-cruiser"))
);
const factory = new URL("../dependency-cruiser/create-boundary-config.cjs", import.meta.url).href;

const writeSources = (directory: string, files: Record<string, string>) => {
  for (const [name, source] of Object.entries(files)) {
    const target = path.join(directory, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, source);
  }
  writeFileSync(
    path.join(directory, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        module: "ESNext",
        verbatimModuleSyntax: true,
        paths: { "@account/*": ["./src/account/*"] },
      },
    })
  );
};

const writeConfig = (
  directory: string,
  consumer: string,
  modules: {
    name: string;
    path: string;
    entrypoints: string[];
    dependsOn?: string[];
  }[]
) => {
  const settings = { baseDir: path.relative(directory, consumer) || ".", modules };
  writeFileSync(
    path.join(directory, "dependency-cruiser.config.mjs"),
    `import createBoundaryConfig from ${JSON.stringify(factory)};\n` +
      `const config = createBoundaryConfig(${JSON.stringify(settings)});\n` +
      `export default { ...config, options: { ...config.options, tsConfig: { fileName: ${JSON.stringify(path.join(consumer, "tsconfig.json"))} } } };\n`
  );
};

const linkModules = (directory: string, links: Record<string, string>) => {
  for (const [name, destination] of Object.entries(links)) {
    const target = path.join(directory, name);
    mkdirSync(path.dirname(target), { recursive: true });
    symlinkSync(path.join(directory, destination), target, "junction");
  }
};

export const withBoundaryFiles = (
  files: Record<string, string>,
  inspect: (directory: string) => void,
  links: Record<string, string> = {}
) => {
  const directory = mkdtempSync(path.join(tmpdir(), "quality-boundary-options-"));

  try {
    writeSources(directory, files);
    linkModules(directory, links);
    inspect(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

export const cruiseBoundaries = (
  files: Record<string, string>,
  modules: {
    name: string;
    path: string;
    entrypoints: string[];
    dependsOn?: string[];
  }[],
  settings: {
    fromParent?: boolean;
    links?: Record<string, string>;
  } = {}
) => {
  const directory = mkdtempSync(path.join(tmpdir(), "quality-boundaries-"));
  const consumer = settings.fromParent === true ? path.join(directory, "consumer") : directory;

  try {
    writeSources(consumer, files);
    linkModules(consumer, settings.links ?? {});
    writeConfig(directory, consumer, modules);
    const roots = Object.keys(files).filter(
      (file) => /\.[cm]?[jt]sx?$/u.test(file) && !file.startsWith("node_modules/")
    );
    const result = spawnSync(
      process.execPath,
      [binary, "--config", "dependency-cruiser.config.mjs", "--output-type", "err-long", ...roots],
      { cwd: directory, encoding: "utf-8", timeout: 15_000, maxBuffer: 1024 * 1024 }
    );
    assert.equal(result.error, undefined);
    assert.ok(result.status === 0 || result.status === 1, result.stderr);
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};
