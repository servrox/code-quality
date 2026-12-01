import { lstatSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { regularFiles } from "../check/git-files.mjs";
import pkg from "../package.json" with { type: "json" };
import type { Config, LintPass } from "./config-types.mjs";
import { verifyPath } from "./config.mjs";
import { lintRoots } from "./lint-settings.mjs";
import { installedTool } from "./process.mjs";
import { supportedFormatFiles, supportedLintFiles } from "./supported-files.mjs";
import type { Targets } from "./targets.mjs";

type Covers = (sources: string[], file: string) => boolean;

const excludedDirectories = new Set(
  readFileSync(new URL("default.ignore", import.meta.url), "utf-8")
    .trim()
    .split("\n")
    .map((pattern) => pattern.slice(0, -1))
);

const maintainedDirectory = (directory: string, sources: string[], covers: Covers) =>
  !directory.split(path.sep).some((part) => excludedDirectories.has(part)) &&
  (covers(sources, directory) || sources.some((source) => covers([directory], source)));

const directoryFiles = (root: string, directory: string, sources: string[], covers: Covers) => {
  const pending = [directory];

  const files: string[] = [];

  for (const current of pending) {
    if (!maintainedDirectory(current, sources, covers)) {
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

const explicitSelection = (root: string, sources: string[], input: string, covers: Covers) => {
  if (input === "") {
    throw new Error("Expected a non-empty source path.");
  }

  const file = verifyPath(root, input);
  const directory = lstatSync(path.join(root, file)).isDirectory();

  if (!directory && !covers(sources, file)) {
    throw new Error(`Outside maintained source coverage: ${file}`);
  }

  const files = directory ? directoryFiles(root, file, sources, covers) : [file];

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

  if (name === "lint" && "typeAware" in gate && gate.typeAware === true) {
    installedTool("oxlint-tsgolint", pkg.peerDependencies["oxlint-tsgolint"]);
  }

  const tool = name === "lint" ? "oxlint" : "oxfmt";
  const entry = installedTool(tool, pkg.peerDependencies[tool]);

  if (entry === undefined) {
    throw new Error(`Missing installed executable for ${tool}`);
  }

  return name === "lint"
    ? supportedLintFiles(root, entry, gate, files)
    : supportedFormatFiles(root, entry, gate, files);
};

export const selectExplicitTargets = (
  root: string,
  config: Config,
  paths: string[],
  covers: Covers
): Targets => {
  const lintSources = lintRoots(config);
  const formatSources = config.format.roots ?? config.roots;
  const sources = [...lintSources, ...formatSources];
  const selections = paths.map((input) => explicitSelection(root, sources, input, covers));
  const directories = selections.filter((selection) => selection.directory);
  const descendants = [...new Set(directories.flatMap(({ files }) => files))].toSorted();

  const lintFiles = new Set(
    config.lint.passes.flatMap((pass) =>
      supportedFiles(
        root,
        "lint",
        pass,
        descendants.filter((file) => covers(pass.roots ?? config.roots, file))
      )
    )
  );

  const formatFiles = new Set(
    supportedFiles(
      root,
      "format",
      config.format,
      descendants.filter((file) => covers(formatSources, file))
    )
  );

  for (const { input, files } of directories) {
    if (!files.some((file) => lintFiles.has(file) || formatFiles.has(file))) {
      throw new Error(`No supported files matched directory: ${input}`);
    }
  }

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
  };
};
