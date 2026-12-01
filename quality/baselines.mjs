import { linkSync, lstatSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

import { createBaseline, findRegressions } from "../src/baseline.mjs";
import { localPath, verifyPath } from "./config.mjs";
import { duplicateBaseline } from "./duplicate-baseline.mjs";
import { captureDuplicates } from "./graphs.mjs";
import { createLintBaseline, findLintRegressions } from "./lint-baseline.mjs";
import { readJson } from "./manifest.mjs";

/** @typedef {import("./config.mjs").Config} Config */
/** @typedef {import("../src/baseline.mjs").Finding} Finding */
/** @typedef {"lint" | "deadcode" | "duplicates" | "architecture"} BaselineGate */
/** @typedef {{root: string, config: Config, gateName: BaselineGate, mode: "create" | "prune", entry: string, measure: () => import("./suite.mjs").Measurement}} Update */

/** @param {string} file - Destination. @param {unknown} current - Expected old value, or null when creating. @param {unknown} baseline - Candidate. */
const writeBaseline = (file, current, baseline) => {
  if (isDeepStrictEqual(current, baseline)) {
    return;
  }

  const directory = mkdtempSync(path.join(path.dirname(file), ".quality-baseline-"));

  try {
    const temporary = path.join(directory, "candidate.json");
    writeFileSync(temporary, `${JSON.stringify(baseline, null, 2)}\n`);

    if (current === null) {
      linkSync(temporary, file);

      return;
    }

    if (lstatSync(file).isSymbolicLink() || !isDeepStrictEqual(readJson(file), current)) {
      throw new Error("The baseline changed during the scan. Review it before retrying.");
    }

    renameSync(temporary, file);
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
};

/** @param {string} root - Root directory. @param {Config} config - Quality configuration. @param {string} entry - jscpd executable. @param {unknown} current - Original baseline, or null for creation. */
const duplicateCandidate = (root, config, entry, current) => {
  const gate = config.duplicates;

  if (gate.exception !== undefined) {
    throw new Error("Activate the duplicate check before creating a baseline.");
  }

  const candidate = captureDuplicates(root, entry, gate, gate.roots ?? config.roots);

  if (current !== null) {
    const previous = duplicateBaseline.parse(current).fingerprints;

    const increased = Object.entries(candidate.fingerprints).some(
      ([key, count]) => count > (previous[key] ?? 0)
    );

    if (increased) {
      throw new Error("Resolve outstanding duplicate regressions before pruning.");
    }
  }

  return candidate;
};

/** @param {string} root - Root directory. @param {string} relative - Baseline path. @param {boolean} creating - Creating a new baseline. @returns {unknown} */
const currentBaseline = (root, relative, creating) => {
  if (creating) {
    if (lstatSync(localPath(root, relative), { throwIfNoEntry: false }) !== undefined) {
      throw new Error(`Baseline already exists: ${relative}. Use prune to remove fixed findings.`);
    }

    return null;
  }

  return readJson(path.join(root, verifyPath(root, relative, "baseline")));
};

/** @param {Update} request - Explicit baseline operation. */
export const updateBaseline = ({ root, config, gateName, mode, entry, measure }) => {
  const { baseline: relative } = config[gateName];

  if (relative === undefined) {
    throw new Error(`Configure a ${gateName} baseline path first.`);
  }

  const creating = mode === "create";
  const file = localPath(root, relative);
  const current = currentBaseline(root, relative, creating);

  if (gateName === "duplicates") {
    const candidate = duplicateCandidate(root, config, entry, current);
    writeBaseline(file, current, candidate);
  } else if (gateName === "lint") {
    const report = measure();

    if (!creating && findLintRegressions(report, current, config.lint).length > 0) {
      throw new Error("Resolve outstanding lint regressions before pruning.");
    }

    writeBaseline(file, current, createLintBaseline(report, config.lint));
  } else {
    const { findings } = measure();

    if (!creating && findRegressions(findings, current).length > 0) {
      throw new Error(`Resolve outstanding ${gateName} regressions before pruning.`);
    }

    writeBaseline(file, current, createBaseline(findings));
  }

  return { gate: gateName, path: relative, mode };
};
