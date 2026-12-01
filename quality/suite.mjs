import { existsSync } from "node:fs";
import path from "node:path";

import { findRegressions } from "../src/baseline.mjs";
import { format, lint } from "./analysis.mjs";
import { gateNames, verifyPath } from "./config.mjs";
import { extensionChecks, verifyExtensions } from "./extensions.mjs";
import { architecture, deadcode, duplicates } from "./graphs.mjs";
import { findLintRegressions } from "./lint-baseline.mjs";
import { selectLintPasses } from "./lint-settings.mjs";
import { readJson } from "./manifest.mjs";
import { installedTool } from "./process.mjs";
import { covers } from "./targets.mjs";

/** @typedef {import("./config.mjs").Config} Config */
/** @typedef {import("./targets.mjs").Targets} Targets */
/** @typedef {import("./manifest.mjs").Manifest} Manifest */
/** @typedef {import("../src/baseline.mjs").Finding} Finding */
/** @typedef {typeof gateNames[number]} Gate */
/** @typedef {Record<string, string>} Peers */
/** @typedef {{root: string, config: Config, peers: Peers, targets: Targets, manifest: Manifest, options?: {allowSelectedBaseline?: boolean}}} Suite */
/** @typedef {{findings: Finding[], regressions?: (Finding | string)[], checked?: number, passes?: import("./lint-baseline.mjs").PassMeasurement[], stdout?: string}} Measurement */

const tools = {
  lint: "oxlint",
  format: "oxfmt",
  deadcode: "knip",
  duplicates: "jscpd",
  architecture: "dependency-cruiser",
};

/** @param {Gate} name - Shared check. @param {Peers} peers - Shipped tool versions. */
export const entryFor = (name, peers) => {
  const tool = tools[name];

  const entry = installedTool(tool, peers[tool]);

  if (entry === undefined || !existsSync(entry)) {
    throw new Error(`Missing installed executable for ${tool}`);
  }

  return entry;
};

/** @param {string} root - Repository root. @param {{ baseline?: string }} gate - Consumer settings. */
export const baselinePath = (root, gate) =>
  gate.baseline === undefined
    ? undefined
    : path.join(root, verifyPath(root, gate.baseline, "baseline"));

/** @typedef {{root:string, config:Config, entry:string, targets:Targets, peers:Peers}} Scan */

/** @param {Scan} scan - Effective path settings. @param {"deadcode" | "architecture"} name - Graph check. */
const scanGraph = ({ root, config, entry }, name) => {
  const gate = config[name];

  if (gate.exception !== undefined) {
    throw new Error(`Remove the recorded ${name} exception to run this check.`);
  }

  if (name === "deadcode") {
    return deadcode(root, entry, gate);
  }

  return architecture(root, entry, gate, gate.roots ?? config.roots);
};

/** @param {Gate} name - Shared check. @param {Scan} scan - Effective invocation. @returns {Measurement} */
export const measure = (name, scan) => {
  const { root, config, entry, targets, peers } = scan;

  const measureLint = () => {
    const selected = selectLintPasses(config, targets, (roots, file) => covers(root, roots, file));

    if (selected.some(({ pass }) => pass.typeAware === true)) {
      installedTool("oxlint-tsgolint", peers["oxlint-tsgolint"]);
    }

    const passes = selected.map(({ id, pass, files }) => ({
      id,
      ...lint(root, entry, pass, { files, partial: !targets.full }),
    }));

    const coverage =
      config.lint.passes.length === 1
        ? { checked: passes[0]?.checked ?? 0 }
        : { stdout: passes.map(({ id, checked }) => `${id}: ${checked} checked`).join("\n") };

    return { findings: passes.flatMap(({ findings }) => findings), passes, ...coverage };
  };

  switch (name) {
    case "lint": {
      return measureLint();
    }

    case "format": {
      return format(root, entry, config.format, { files: targets.format, partial: !targets.full });
    }

    case "deadcode":
    case "architecture": {
      return scanGraph(scan, name);
    }

    case "duplicates": {
      const gate = config.duplicates;

      if (gate.exception !== undefined) {
        throw new Error("Remove the recorded duplicates exception to run this check.");
      }

      return duplicates(root, entry, gate, {
        files: gate.roots ?? config.roots,
        baseline: baselinePath(root, gate),
      });
    }

    default: {
      throw new Error("Unknown quality check.");
    }
  }
};

/** @param {Measurement} report - Validated findings. @param {string | undefined} file - Approved baseline path. */
const evaluate = (report, file) => {
  const { findings } = report;

  const regressions =
    report.regressions ??
    (file === undefined ? findings : findRegressions(findings, readJson(file)));

  if (regressions.length > 0) {
    return { ...report, regressions, status: "failed" };
  }

  if (findings.length > 0 && file !== undefined) {
    return { ...report, regressions, status: "baseline" };
  }

  const empty =
    report.passes === undefined
      ? report.checked === 0
      : report.passes.every(({ checked }) => checked === 0);

  return { ...report, regressions, status: empty ? "no-files" : "passed" };
};

/** @param {Gate} name - Shared check. @param {Suite} invocation - Effective suite settings. */
const executeGate = (name, { root, config, peers, targets, options }) => {
  const gate = config[name];

  if ("exception" in gate && gate.exception !== undefined) {
    return { name, status: "exception", ...gate.exception };
  }

  const entry = entryFor(name, peers);

  const report = measure(name, { root, config, entry, targets, peers });
  const useBaseline = targets.full || options?.allowSelectedBaseline === true;
  const file = useBaseline ? baselinePath(root, gate) : undefined;

  if (name === "lint" && file !== undefined) {
    report.regressions = findLintRegressions(report, readJson(file), config.lint);
  }

  return { name, ...evaluate(report, file) };
};

/** @template T @param {string} name - Gate name. @param {() => T} run - Gate operation. */
export const guard = (name, run) => {
  try {
    return run();
  } catch (error) {
    return {
      name,
      status: "blocked",
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

/** @param {Suite} invocation - Effective suite settings. */
export const checkSuite = (invocation) => {
  const { config, manifest, root, targets } = invocation;
  /** @type {readonly Gate[]} */
  const names = targets.full ? gateNames : ["lint", "format"];

  const gates = names.map((name) => {
    const emptyLint = name === "lint" && targets.lint.length === 0;
    const emptyFormat = name === "format" && targets.format.length === 0;

    if (emptyLint || emptyFormat) {
      return { name, status: "no-files", checked: 0 };
    }

    return guard(name, () => executeGate(name, invocation));
  });

  if (!targets.full) {
    return gates;
  }

  verifyExtensions(manifest, config.extensions);

  return [...gates, ...extensionChecks(root, config.extensions, manifest)];
};
