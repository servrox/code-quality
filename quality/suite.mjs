import { existsSync } from "node:fs";
import path from "node:path";

import { findRegressions } from "../src/baseline.mjs";
import { format, lint } from "./analysis.mjs";
import { gateNames, verifyPath } from "./config.mjs";
import { extensionChecks, verifyExtensions } from "./extensions.mjs";
import { architecture, deadcode, duplicates } from "./graphs.mjs";
import { lintTypeAware } from "./lint-settings.mjs";
import { installedTool, readJson } from "./process.mjs";
import { covers } from "./targets.mjs";

/** @typedef {import("./config.mjs").Config} Config */
/** @typedef {import("./targets.mjs").Targets} Targets */
/** @typedef {import("./manifest.mjs").Manifest} Manifest */
/** @typedef {import("../src/baseline.mjs").Finding} Finding */
/** @typedef {typeof gateNames[number]} Gate */
/** @typedef {Record<string, string>} Peers */
/** @typedef {{root: string, config: Config, peers: Peers, targets: Targets, manifest: Manifest, options?: {allowSelectedBaseline?: boolean}}} Suite */
/** @typedef {{findings: Finding[], regressions?: (Finding | string)[], checked?: number}} Measurement */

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

/** @typedef {{root:string, config:Config, entry:string, targets:Targets}} Scan */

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
  const { root, config, entry, targets } = scan;

  const measureLint = () => {
    /** @type {Finding[]} */
    const findings = [];
    let checked = 0;

    for (const pass of config.lint.passes) {
      const roots = pass.roots ?? config.roots;

      const files = targets.full ? roots : targets.lint.filter((file) => covers(root, roots, file));

      if (files.length === 0) {
        continue;
      }

      const result = lint(root, entry, pass, { files, partial: !targets.full });
      checked = Math.max(checked, result.checked);
      findings.push(...result.findings);
    }

    return { findings, checked };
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

  return { ...report, regressions, status: report.checked === 0 ? "no-files" : "passed" };
};

/** @param {Gate} name - Shared check. @param {Suite} invocation - Effective suite settings. */
const executeGate = (name, { root, config, peers, targets, options }) => {
  const gate = config[name];

  if ("exception" in gate && gate.exception !== undefined) {
    return { name, status: "exception", ...gate.exception };
  }

  const entry = entryFor(name, peers);

  if (name === "lint" && lintTypeAware(config)) {
    installedTool("oxlint-tsgolint", peers["oxlint-tsgolint"]);
  }

  const report = measure(name, { root, config, entry, targets });
  const useBaseline = targets.full || options?.allowSelectedBaseline === true;
  const file = useBaseline ? baselinePath(root, gate) : undefined;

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
