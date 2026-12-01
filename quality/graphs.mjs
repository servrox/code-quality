import { lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import duplicatePreset from "../jscpd/core.json" with { type: "json" };
import { normalizeKnip } from "../src/baseline.mjs";
import { verifyPath } from "./config.mjs";
import { duplicateBaseline } from "./duplicate-baseline.mjs";
import { coverageSchema, verifyArchitectureCoverage } from "./graph-coverage.mjs";
import { readJson } from "./manifest.mjs";
import { runTool, toolError } from "./process.mjs";

/** @typedef {{ config?: string }} GraphConfig */
/** @typedef {{ ignore: string[], threshold?: number }} DuplicateConfig */
/** @typedef {{ files: string[], baseline?: string }} DuplicateSelection */
/** @typedef {DuplicateSelection & { capture?: boolean }} DuplicateScan */

const reporter = fileURLToPath(new URL("knip-reporter.mjs", import.meta.url));

const architecturePreset = fileURLToPath(
  new URL("../dependency-cruiser/core.cjs", import.meta.url)
);

const defaultArchitectureExclude = readFileSync(new URL("default.ignore", import.meta.url), "utf-8")
  .trim()
  .split(/\r?\n/u)
  .map((directory) => directory.slice(0, -1).replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
  .join("|");

const checkedFiles = z.object({
  processed: z.number().int().positive("Knip processed no source files."),
  configFilePath: z.string().min(1).optional(),
  configurationHints: z
    .array(
      z.object({
        type: z.string().min(1),
        identifier: z.string().min(1),
        filePath: z.string().min(1).optional(),
        workspaceName: z.string().min(1).optional(),
        reason: z.string().min(1).optional(),
      })
    )
    .default([]),
});

const violation = z.object({
  from: z.string().min(1),
  to: z.string(),
  rule: z.object({ name: z.string().min(1), severity: z.string() }),
  cycle: z
    .array(z.union([z.string(), z.object({ name: z.string() }).transform(({ name }) => name)]))
    .optional(),
});

const architectureReport = z.object({
  summary: coverageSchema.extend({
    advisedExitCode: z.number().int().nonnegative(),
    totalCruised: z.number().int().positive("Dependency Cruiser analyzed no modules."),
    violations: z.array(violation),
  }),
});

const counts = z.object({
  sources: z.number().int().positive("jscpd analyzed no source files."),
  clones: z.number().int().nonnegative(),
  newClones: z.number().int().nonnegative(),
  percentage: z.number().min(0).max(100),
});

const cloneFile = z.object({ name: z.string().min(1), start: z.number().int().positive() });

const duplicateReport = z.object({
  statistics: z.object({ total: counts }),
  duplicates: z.array(
    z.object({ firstFile: cloneFile, secondFile: cloneFile, isNew: z.boolean() })
  ),
});

/** @param {string} root @param {string} entry @param {GraphConfig} gate */
export const deadcode = (root, entry, gate) => {
  const directory = mkdtempSync(path.join(tmpdir(), "quality-knip-"));

  try {
    const issues = path.join(directory, "issues.json");

    const result = runTool(root, "knip", entry, [
      ...(gate.config === undefined ? [] : ["--config", gate.config]),
      "--reporter",
      "json",
      "--output-file",
      `json=${issues}`,
      "--reporter",
      reporter,
      "--no-progress",
    ]);

    if (result.status > 1) {
      throw toolError("Knip", result);
    }

    const coverage = checkedFiles.parse(JSON.parse(z.string().parse(result.stdout)));

    const findings = normalizeKnip(readJson(issues), {
      configurationHints: coverage.configurationHints,
      configFile: coverage.configFilePath ?? gate.config ?? "package.json",
    });

    const { processed } = coverage;

    if (result.status !== 0 && findings.length === 0) {
      throw toolError("Knip", result);
    }

    return { checked: processed, findings };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

/** @param {string} root - Repository directory. @param {GraphConfig} gate - Consumer architecture settings. */
const architectureArgs = (root, gate) => {
  const args = ["--config", gate.config ?? architecturePreset];
  const tsConfig = "tsconfig.json";

  if (
    gate.config === undefined &&
    lstatSync(path.join(root, tsConfig), { throwIfNoEntry: false }) !== undefined
  ) {
    args.push("--ts-config", verifyPath(root, tsConfig, "architecture TypeScript configuration"));
  }

  return args;
};

/** @param {string} root @param {string} entry @param {GraphConfig} gate @param {string[]} files */
export const architecture = (root, entry, gate, files) => {
  const result = runTool(root, "dependency-cruiser", entry, [
    ...architectureArgs(root, gate),
    ...(gate.config === undefined
      ? ["--exclude", `(?:^|/)(?:${defaultArchitectureExclude})(?:/|$)`]
      : []),
    "--output-type",
    "json",
    "--no-ignore-known",
    "--no-cache",
    "--",
    ...files.map((file) => `./${file}`),
  ]);

  if (result.status !== 0 && result.stdout.trim() === "") {
    throw toolError("Dependency Cruiser", result);
  }

  const { summary } = architectureReport.parse(JSON.parse(z.string().parse(result.stdout)));

  if (result.status !== 0 && result.status !== summary.advisedExitCode) {
    throw toolError("Dependency Cruiser", result);
  }

  verifyArchitectureCoverage(summary, files);

  const findings = summary.violations
    .filter(({ rule }) => rule.severity !== "ignore")
    .map(({ from, to, rule, cycle }) => ({
      file: from,
      rule: rule.name,
      message: [to, ...(cycle ?? [])].join(" → "),
      value: 1,
    }));

  if (summary.advisedExitCode !== 0 && findings.length === 0) {
    throw toolError("Dependency Cruiser", result);
  }

  return { findings, checked: summary.totalCruised };
};

/** @param {z.infer<typeof duplicateReport>} report @param {number} threshold
 *  @param {{ baseline?: string, capture?: boolean }} selection - Whether this scan compares against a captured baseline.
 */
const assessDuplicates = (report, threshold, selection) => {
  const { baseline, capture } = selection;
  const { total } = report.statistics;

  const findings = report.duplicates.map(({ firstFile, secondFile, isNew }) => ({
    file: firstFile.name,
    message: `line ${firstFile.start} matches ${secondFile.name}:${secondFile.start}`,
    rule: isNew ? "new duplicate" : "duplicate",
    value: 1,
  }));

  const exceedsLimit = total.percentage > threshold || (threshold === 0 && total.clones > 0);
  const regressions = [];

  if (exceedsLimit) {
    regressions.push(`Duplicate limit exceeded: ${total.percentage}%, maximum ${threshold}%.`);
  }

  if (baseline !== undefined && capture !== true && total.newClones > 0) {
    regressions.push(`New duplicate pairs: ${total.newClones}.`);
  }

  return { checked: total.sources, findings, regressions, metrics: total };
};

/** @param {string} root @param {string} entry
 *  @param {{ directory: string, gate: DuplicateConfig }} context @param {DuplicateScan} selection
 */
const scanDuplicates = (root, entry, { directory, gate }, selection) => {
  const { files, baseline, capture } = selection;
  const config = path.join(directory, "jscpd.json");
  const threshold = gate.threshold ?? (baseline === undefined ? 0 : duplicatePreset.threshold);
  const args = ["--config", config, "--output", directory, "--fail-on-empty", "--no-colors"];

  writeFileSync(
    config,
    JSON.stringify({
      ...duplicatePreset,
      threshold,
      ignore: [...duplicatePreset.ignore, ...gate.ignore],
      reporters: ["json"],
    })
  );

  if (baseline !== undefined) {
    args.push(
      "--baseline",
      baseline,
      ...(capture === true ? ["--update-baseline"] : ["--fail-on-new-clones", "0"])
    );
  }

  const result = runTool(root, "jscpd", entry, [...args, "--", ...files]);

  if (result.status > 1) {
    throw toolError("jscpd", result);
  }

  const report = duplicateReport.parse(readJson(path.join(directory, "jscpd-report.json")));
  const assessed = assessDuplicates(report, threshold, selection);

  if (result.status !== 0 && assessed.regressions.length === 0) {
    throw toolError("jscpd", result);
  }

  return assessed;
};

/** @param {string} root @param {string} entry @param {DuplicateConfig} gate @param {DuplicateSelection} selection */
export const duplicates = (root, entry, gate, selection) => {
  if (selection.baseline !== undefined) {
    duplicateBaseline.parse(readJson(selection.baseline));
  }

  const directory = mkdtempSync(path.join(tmpdir(), "quality-duplicates-"));

  try {
    return scanDuplicates(root, entry, { directory, gate }, selection);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

/** @param {string} root @param {string} entry @param {DuplicateConfig} gate @param {string[]} files */
export const captureDuplicates = (root, entry, gate, files) => {
  const directory = mkdtempSync(path.join(tmpdir(), "quality-duplicates-"));

  try {
    const baseline = path.join(directory, "baseline.json");

    const scan = scanDuplicates(
      root,
      entry,
      { directory, gate },
      { files, baseline, capture: true }
    );

    if (scan.regressions.length > 0) {
      throw new Error(scan.regressions.join("\n"));
    }

    return duplicateBaseline.parse(readJson(baseline));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};
