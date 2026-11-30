import { findRegressions } from "../src/baseline.mjs";
import { gateNames } from "./config.mjs";
import { duplicateBaseline } from "./duplicate-baseline.mjs";
import { verifyExtensions } from "./extensions.mjs";
import { readJson } from "./manifest.mjs";
import { installedTool } from "./process.mjs";
import { scripts } from "./setup.mjs";
import { baselinePath, entryFor, guard } from "./suite.mjs";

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

/** @param {string} root - Consumer root. @param {Config} config - Effective settings. @param {Manifest} manifest - Consumer manifest. @param {Record<string,string>} peers - Shipped tool versions. */
export const doctor = (root, config, manifest, peers) => {
  const issues = manifestIssues(manifest);
  verifyExtensions(manifest, config.extensions);

  const gates = gateNames.map((name) =>
    guard(name, () => {
      const gate = config[name];

      if (gate.exception !== undefined) {
        return { name, status: "exception", ...gate.exception };
      }

      entryFor(name, peers);

      if (name === "lint" && config.lint.typeAware === true) {
        installedTool("oxlint-tsgolint", peers["oxlint-tsgolint"]);
      }

      const file = baselinePath(root, gate);

      if (file !== undefined) {
        const baseline = readJson(file);

        if (name === "duplicates") {
          duplicateBaseline.parse(baseline);
        } else {
          findRegressions([], baseline);
        }
      }

      return { name, status: "configured", roots: gate.roots ?? config.roots };
    })
  );

  if (issues.length > 0) {
    return [{ name: "manifest", status: "blocked", error: issues.join("\n") }, ...gates];
  }

  return gates;
};
