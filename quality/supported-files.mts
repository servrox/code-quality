import path from "node:path";

import { format, lint } from "./analysis.mjs";
import type { Config, LintPass } from "./config-types.mjs";
import { discoverLintFiles } from "./lint-discovery.mjs";

export const supportedLintFiles = (
  root: string,
  entry: string,
  pass: LintPass,
  files: string[]
): string[] => {
  // Native discovery is line-delimited. Inspect exceptional literal paths through
  // JSON instead, while retaining one batched discovery for ordinary filenames.
  const lineBreakPaths = new Set(files.filter((file) => /[\r\n]/u.test(file)));

  const discovered = new Set(
    discoverLintFiles(
      root,
      entry,
      pass,
      files.filter((file) => !lineBreakPaths.has(file))
    )
  );

  return [...new Set(files)].filter((file) => {
    if (lineBreakPaths.has(file)) {
      return lint(root, entry, pass, { files: [file], partial: true }).checked === 1;
    }

    return discovered.has(path.relative(root, path.resolve(root, file)).split(path.sep).join("/"));
  });
};

const formatBatch = (
  root: string,
  entry: string,
  gate: Config["format"],
  files: string[]
): string[] => {
  const { checked } = format(root, entry, gate, { files, partial: true });

  if (!Number.isInteger(checked) || checked < 0 || checked > files.length) {
    throw new Error(`Oxfmt reported ${checked} checked files for a selection of ${files.length}.`);
  }

  if (checked === 0) {
    return [];
  }

  if (checked === files.length) {
    return files;
  }

  // Only mixed batches need more native checks; never approximate ignores or associations.
  const middle = Math.floor(files.length / 2);

  const supported = [
    ...formatBatch(root, entry, gate, files.slice(0, middle)),
    ...formatBatch(root, entry, gate, files.slice(middle)),
  ];

  if (supported.length !== checked) {
    throw new Error(
      `Oxfmt coverage changed between batch checks: expected ${checked}, found ${supported.length}.`
    );
  }

  return supported;
};

export const supportedFormatFiles = (
  root: string,
  entry: string,
  gate: Config["format"],
  files: string[]
): string[] => (files.length === 0 ? [] : formatBatch(root, entry, gate, [...new Set(files)]));
