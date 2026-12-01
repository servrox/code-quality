import { lstatSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { regularFiles } from "../check/git-files.mjs";
import pkg from "../package.json" with { type: "json" };
import type { Config, LintPass } from "./config-types.mjs";
import { verifyPath } from "./config.mjs";
import { lintPassTypeAware, lintRoots } from "./lint-settings.mjs";
import { installedTool } from "./process.mjs";
import { supportedFormatFiles, supportedLintFiles } from "./supported-files.mjs";
import type { Targets } from "./targets.mjs";

type Covers = (sources: string[], file: string) => boolean;

interface Discovery {
  root: string;
  mode: string;
  errors: NonNullable<Targets["errors"]>;
}

const excludedDirectories = new Set(
  readFileSync(new URL("default.ignore", import.meta.url), "utf-8")
    .trim()
    .split(/\r?\n/u)
    .map((pattern) => pattern.slice(0, -1))
);

const maintainedDirectory = (directory: string, config: Config, covers: Covers) => {
  const parts = directory.split(path.sep);

  // Do not turn dependency or VCS trees into explicit file operands.
  if (parts.includes("node_modules") || parts.includes(".git")) {
    return false;
  }

  return [...config.lint.passes, config.format].some((gate) => {
    const sources = gate.roots ?? config.roots;

    const included =
      covers(sources, directory) || sources.some((source) => covers([directory], source));

    return (
      included &&
      (gate.config !== undefined || !parts.some((part) => excludedDirectories.has(part)))
    );
  });
};

const directoryFiles = (root: string, directory: string, config: Config, covers: Covers) => {
  const pending = [directory];
  const sources = [...lintRoots(config), ...(config.format.roots ?? config.roots)];
  const files: string[] = [];

  for (const current of pending) {
    if (!maintainedDirectory(current, config, covers)) {
      continue;
    }

    for (const entry of readdirSync(path.join(root, current), { withFileTypes: true })) {
      const file = path.join(current, entry.name);

      if (entry.isDirectory()) {
        pending.push(file);
      } else if (entry.isFile() && covers(sources, file)) {
        files.push(file.split(path.sep).join("/"));
      }
    }
  }

  return regularFiles(root, files);
};

const explicitSelection = (root: string, config: Config, input: string, covers: Covers) => {
  if (input === "") {
    throw new Error("Expected a non-empty source path.");
  }

  const file = verifyPath(root, input);
  const directory = lstatSync(path.join(root, file)).isDirectory();
  const sources = [...lintRoots(config), ...(config.format.roots ?? config.roots)];

  if (!directory && !covers(sources, file)) {
    throw new Error(`Outside maintained source coverage: ${file}`);
  }

  const files = directory
    ? directoryFiles(root, file, config, covers)
    : [file.split(path.sep).join("/")];

  if (files.length === 0) {
    throw new Error(`No maintained files matched directory: ${input}`);
  }

  return { input, directory, files };
};

const supportedFiles = (
  root: string,
  name: "lint" | "format",
  gate: LintPass | Config["format"],
  files: string[]
) => {
  if (files.length === 0) {
    return [];
  }

  const tool = name === "lint" ? "oxlint" : "oxfmt";
  const entry = installedTool(tool, pkg.peerDependencies[tool]);

  if (entry === undefined) {
    throw new Error(`Missing installed executable for ${tool}`);
  }

  const supported =
    name === "lint"
      ? supportedLintFiles(root, entry, gate, files)
      : supportedFormatFiles(root, entry, gate, files);

  if (name === "lint" && supported.length > 0 && lintPassTypeAware(root, entry, gate)) {
    installedTool("oxlint-tsgolint", pkg.peerDependencies["oxlint-tsgolint"]);
  }

  return supported;
};

const discoverSupported = (
  discovery: Discovery,
  name: "lint" | "format",
  gate: LintPass | Config["format"],
  files: string[]
) => {
  try {
    return supportedFiles(discovery.root, name, gate, files);
  } catch (error) {
    if (discovery.mode === "fix") {
      throw error;
    }

    discovery.errors.push({ name, error: error instanceof Error ? error.message : String(error) });

    return [];
  }
};

const validateDirectories = (
  directories: { input: string; files: string[] }[],
  lint: Set<string>,
  format: Set<string>,
  errors: Discovery["errors"]
) => {
  if (errors.length > 0) {
    return;
  }

  for (const { input, files } of directories) {
    if (!files.some((file) => lint.has(file) || format.has(file))) {
      throw new Error(`No supported files matched directory: ${input}`);
    }
  }
};

export const selectExplicitTargets = (
  root: string,
  config: Config,
  { mode, paths }: { mode: string; paths: string[] },
  covers: Covers
): Targets => {
  const lintSources = lintRoots(config);
  const formatSources = config.format.roots ?? config.roots;
  const selections = paths.map((input) => explicitSelection(root, config, input, covers));
  const directories = selections.filter((selection) => selection.directory);
  const descendants = [...new Set(directories.flatMap(({ files }) => files))].toSorted();
  const discovery: Discovery = { root, mode, errors: [] };

  const lintFiles = new Set(
    config.lint.passes.flatMap((pass) =>
      discoverSupported(
        discovery,
        "lint",
        pass,
        descendants.filter((file) => covers(pass.roots ?? config.roots, file))
      )
    )
  );

  const formatFiles = new Set(
    discoverSupported(
      discovery,
      "format",
      config.format,
      descendants.filter((file) => covers(formatSources, file))
    )
  );

  validateDirectories(directories, lintFiles, formatFiles, discovery.errors);

  // Explicit files retain the strict fix preflight even when also reached through a directory.
  const explicit = selections
    .filter((selection) => !selection.directory)
    .flatMap(({ files }) => files);

  return {
    lint: [
      ...new Set([...lintFiles, ...explicit.filter((file) => covers(lintSources, file))]),
    ].toSorted(),
    format: [
      ...new Set([...formatFiles, ...explicit.filter((file) => covers(formatSources, file))]),
    ].toSorted(),
    full: false,
    ...(discovery.errors.length > 0 && { errors: discovery.errors }),
  };
};
