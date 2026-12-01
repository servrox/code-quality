import { findRegressions } from "../src/baseline.mjs";
import { gateNames } from "./config.mjs";
import { duplicateBaseline } from "./duplicate-baseline.mjs";
import { verifyExtensions } from "./extensions.mjs";
import { validateLintBaseline } from "./lint-baseline.mjs";
import { lintRoots, lintTypeAware } from "./lint-settings.mjs";
import { readJson } from "./manifest.mjs";
import { installedTool } from "./process.mjs";
import { scripts } from "./setup.mjs";
import { baselinePath, entryFor, guard } from "./suite.mjs";
import { typeAwareCoverage } from "./typescript-coverage.mjs";

/** @typedef {import("./config.mjs").Config} Config */
/** @typedef {import("./manifest.mjs").Manifest} Manifest */

/** @param {Manifest} manifest - Consumer manifest. */
const manifestIssues = (manifest) => {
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

/** @param {Config} config - Effective settings. @param {typeof gateNames[number]} name - Gate name. */
const configuredRoots = (config, name) => {
  if (name === "lint") {
    return lintRoots(config);
  }

  return config[name].roots ?? config.roots;
};

/** @param {string} root - Consumer root. @param {Config} config - Effective settings. @param {Manifest} manifest - Consumer manifest. @param {Record<string,string>} peers - Shipped tool versions. */
export const doctor = (root, config, manifest, peers) => {
  const issues = manifestIssues(manifest);
  verifyExtensions(manifest, config.extensions);

  const gates = gateNames.map((name) =>
    guard(name, () => {
      const gate = config[name];

      if ("exception" in gate && gate.exception !== undefined) {
        return { name, status: "exception", ...gate.exception };
      }

      entryFor(name, peers);

      if (name === "lint" && lintTypeAware(config)) {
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
