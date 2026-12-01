import { existsSync } from "node:fs";
import path from "node:path";

import { findRegressions } from "../src/baseline.mjs";
import { format, lint } from "./analysis.mjs";
import type { Config } from "./config-types.mjs";
import { gateNames, verifyPath } from "./config.mjs";
import { extensionChecks, verifyExtensions } from "./extensions.mjs";
import { architecture, deadcode, duplicates } from "./graphs.mjs";
import { findLintRegressions } from "./lint-baseline.mjs";
import { lintPassTypeAware, selectLintPasses } from "./lint-settings.mjs";
import type { Manifest } from "./manifest.mjs";
import { readJson } from "./manifest.mjs";
import type { Measurement } from "./measurement-types.mjs";
import { installedTool } from "./process.mjs";
import type { Gate as ReportGate } from "./report.mjs";
import { supportedLintFiles } from "./supported-files.mjs";
import type { Targets } from "./targets.mjs";
import { covers } from "./targets.mjs";

type Gate = (typeof gateNames)[number];

type Peers = Record<string, string>;

interface Suite {
  root: string;
  config: Config;
  peers: Peers;
  targets: Targets;
  manifest: Manifest;
  options?: {
    allowSelectedBaseline?: boolean;
  };
}

const tools = {
  lint: "oxlint",
  format: "oxfmt",
  deadcode: "knip",
  duplicates: "jscpd",
  architecture: "dependency-cruiser",
};

export const entryFor = (name: Gate, peers: Peers): string => {
  const tool = tools[name];

  const entry = installedTool(tool, peers[tool]);

  if (entry === undefined || !existsSync(entry)) {
    throw new Error(`Missing installed executable for ${tool}`);
  }

  return entry;
};

export const baselinePath = (
  root: string,
  gate: {
    baseline?: string;
  }
): string | undefined =>
  gate.baseline === undefined
    ? undefined
    : path.join(root, verifyPath(root, gate.baseline, "baseline"));

interface Scan {
  root: string;
  config: Config;
  entry: string;
  targets: Targets;
  peers: Peers;
}

const scanGraph = ({ root, config, entry }: Scan, name: "deadcode" | "architecture") => {
  const gate = config[name];

  if (gate.exception !== undefined) {
    throw new Error(`Remove the recorded ${name} exception to run this check.`);
  }

  if (name === "deadcode") {
    return deadcode(root, entry, gate);
  }

  return architecture(root, entry, gate, gate.roots ?? config.roots);
};

export const measure = (name: Gate, scan: Scan): Measurement => {
  const { root, config, entry, targets, peers } = scan;

  const measureLint = () => {
    const selected = selectLintPasses(config, targets, (roots, file) => covers(root, roots, file));

    const needsTypePeer = selected.some(
      ({ pass, files }) =>
        (targets.full || supportedLintFiles(root, entry, pass, files).length > 0) &&
        lintPassTypeAware(root, entry, pass)
    );

    if (needsTypePeer) {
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

const evaluate = (report: Measurement, file: string | undefined) => {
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

const executeGate = (name: Gate, { root, config, peers, targets, options }: Suite) => {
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

export const guard = <T,>(
  name: string,
  run: () => T
): T | { name: string; status: "blocked"; error: string } => {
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

export const checkSuite = (invocation: Suite): ReportGate[] => {
  const { config, manifest, root, targets } = invocation;

  const names: readonly Gate[] = targets.full ? gateNames : ["lint", "format"];

  const gates = names.map((name) => {
    const error = targets.errors?.find((issue) => issue.name === name);

    if (error !== undefined) {
      return { ...error, status: "blocked" };
    }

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
