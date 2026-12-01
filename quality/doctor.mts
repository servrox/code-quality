import { findRegressions } from "../src/baseline.mjs";
import type { Config } from "./config-types.mjs";
import { gateNames } from "./config.mjs";
import { duplicateBaseline } from "./duplicate-baseline.mjs";
import { verifyExtensions } from "./extensions.mjs";
import { validateLintBaseline } from "./lint-baseline.mjs";
import { lintRoots, lintTypeAware } from "./lint-settings.mjs";
import type { Manifest } from "./manifest.mjs";
import { readJson } from "./manifest.mjs";
import { installedTool } from "./process.mjs";
import type { Gate as ReportGate } from "./report.mjs";
import { scripts } from "./setup.mjs";
import { baselinePath, entryFor, guard } from "./suite.mjs";
import { typeAwareCoverage } from "./typescript-coverage.mjs";

const manifestIssues = (manifest: Manifest) => {
  const issues = [];

  if (manifest.devDependencies?.["@servrox/code-quality"] !== "latest") {
    issues.push("Declare @servrox/code-quality as latest in root devDependencies.");
  }

  for (const [name, expected] of Object.entries(scripts)) {
    if (manifest.scripts?.[name] !== expected) {
      issues.push(`Set ${name} to ${expected}`);
    }
  }

  return issues;
};

const configuredRoots = (config: Config, name: (typeof gateNames)[number]) => {
  if (name === "lint") {
    return lintRoots(config);
  }

  return config[name].roots ?? config.roots;
};

export const doctor = (
  root: string,
  config: Config,
  manifest: Manifest,
  peers: Record<string, string>
): (ReportGate & { roots?: string[] })[] => {
  const issues = manifestIssues(manifest);
  verifyExtensions(manifest, config.extensions);

  const gates = gateNames.map((name) =>
    guard(name, () => {
      const gate = config[name];

      if ("exception" in gate && gate.exception !== undefined) {
        return { name, status: "exception", ...gate.exception };
      }

      const entry = entryFor(name, peers);

      if (name === "lint" && lintTypeAware(root, entry, config)) {
        installedTool("oxlint-tsgolint", peers["oxlint-tsgolint"]);
      }

      const file = baselinePath(root, gate);

      if (file !== undefined) {
        const baseline = readJson(file);

        if (name === "lint") {
          validateLintBaseline(baseline, config.lint);
        } else if (name === "duplicates") {
          duplicateBaseline.parse(baseline);
        } else {
          findRegressions([], baseline);
        }
      }

      return { name, status: "configured", roots: configuredRoots(config, name) };
    })
  );

  const uncovered = typeAwareCoverage(root, config);

  const coverage =
    uncovered.length === 0
      ? []
      : [{ name: "typescript", status: "blocked", error: uncovered.join("\n") }];

  if (issues.length > 0) {
    return [
      { name: "manifest", status: "blocked", error: issues.join("\n") },
      ...coverage,
      ...gates,
    ];
  }

  return [...coverage, ...gates];
};
