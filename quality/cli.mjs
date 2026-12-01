#!/usr/bin/env node
import { realpathSync } from "node:fs";

import pkg from "../package.json" with { type: "json" };
import { updateBaseline } from "./baselines.mjs";
import { parseBaseline, parseCommand } from "./cli-args.mjs";
import { loadConfig, validateConfig } from "./config.mjs";
import { doctor } from "./doctor.mjs";
import { fixFiles } from "./fix.mjs";
import { readManifest } from "./manifest.mjs";
import { renderReport } from "./report.mjs";
import { setup } from "./setup.mjs";
import { checkSuite, entryFor, measure } from "./suite.mjs";
import { selectTargets } from "./targets.mjs";

const usage = `Usage: code-quality <command>
  check [--scope NAME | -- FILE...]  Run the full suite, or lint and format a selection.
  changed [--base REF] [-- PATHSPEC...]  Check changed files using Git.
  report [--json] [--scope NAME | -- FILE...]  Report results and regressions.
  fix (--scope NAME | -- FILE...)    Safely lint-fix and format a named scope or explicit files.
  doctor                             Verify the setup, tools and paths.
  setup|repair [--apply]             Preview or write the standard manifest entries.
  baseline create|prune GATE         Write a reviewed baseline for lint, deadcode, duplicates or architecture.`;

const peers = pkg.peerDependencies;

/** @typedef {import("./cli-args.mjs").Command} Command */
/** @typedef {Awaited<ReturnType<typeof loadConfig>>} Config */
/** @typedef {ReturnType<typeof readManifest>} Manifest */

/** @param {string} root - Repository root. @param {Config} config - Quality configuration. @param {string[]} paths - Operation and gate. */
const runBaseline = (root, config, paths) => {
  const [mode, gateName] = parseBaseline(paths);
  const targets = selectTargets(root, config, { mode: "baseline", paths: [] });

  const entry = entryFor(gateName, peers);

  const result = updateBaseline({
    root,
    config,
    gateName,
    mode,
    entry,
    measure: () => measure(gateName, { root, config, entry, targets, peers }),
  });

  console.log(`${result.mode}: ${result.path}`);

  return 0;
};

/** @param {{root: string, config: Config, manifest: Manifest}} workspace - Consumer workspace. @param {Command} command - Requested operation. */
const runQuality = ({ root, config, manifest }, command) => {
  const { mode, paths, json, scope } = command;
  const targets = selectTargets(root, config, command);

  if (mode === "fix") {
    fixFiles({ root, config, peers, targets });
  }

  const allowSelectedBaseline =
    (paths.length > 0 || scope !== undefined) && (mode === "fix" || mode === "report");

  const gates = checkSuite({
    root,
    config,
    manifest,
    peers,
    targets,
    options: { allowSelectedBaseline },
  });

  if (scope !== undefined && gates.every(({ status }) => status === "no-files")) {
    gates.push({
      name: "scope",
      status: "blocked",
      error: `No supported files were checked in scope ${scope}.`,
    });
  }

  return renderReport({ mode, gates, full: targets.full, json });
};

/** @param {Command} command - Requested operation. */
const execute = async (command) => {
  const { mode, paths, apply, json } = command;
  const root = realpathSync(process.cwd());
  const manifest = readManifest(root);

  if (mode === "setup" || mode === "repair") {
    console.log(JSON.stringify(setup(root, { apply, peerDependencies: peers }, manifest), null, 2));

    return 0;
  }

  const config = await loadConfig(root);
  validateConfig(root, config);

  if (mode === "doctor") {
    return renderReport({ mode, gates: doctor(root, config, manifest, peers), json });
  }

  if (mode === "baseline") {
    return runBaseline(root, config, paths);
  }

  return runQuality({ root, config, manifest }, command);
};

const main = async () => {
  const command = parseCommand(process.argv.slice(2));

  if (command.mode === "help") {
    console.log(usage);

    return 0;
  }

  if (command.mode === "version") {
    console.log(pkg.version);

    return 0;
  }

  return await execute(command);
};

try {
  process.exitCode = await main();
} catch (error) {
  console.error("code-quality:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
