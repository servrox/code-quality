import { format, lint } from "./analysis.mjs";
import { installedTool } from "./process.mjs";
import { entryFor } from "./suite.mjs";
import { covers } from "./targets.mjs";

/** @typedef {import("./config.mjs").Config} Config */
/** @typedef {import("./config.mjs").LintPass} LintPass */
/** @typedef {import("./targets.mjs").Targets} Targets */
/** @typedef {Record<string, string>} Peers */
/** @typedef {"format" | "lint"} ToolName */

const runners = { format, lint };

/**
 * @param {ToolName} name - Tool to run.
 * @param {LintPass | Config["format"]} gate - One Oxlint pass or the formatter.
 * @param {{root: string, peers: Peers}} workspace - Requested quality scope.
 * @param {string[]} selected - Files this tool can change.
 */
const prepare = (name, gate, { root, peers }, selected) => {
  const files = new Set(selected);

  if (name === "lint" && gate.typeAware === true) {
    installedTool("oxlint-tsgolint", peers["oxlint-tsgolint"]);
  }

  const entry = entryFor(name, peers);
  const runner = runners[name];

  /** @type {string[]} */
  const writable = [];

  return {
    /** @param {string} file - Explicit source file. */
    check(file) {
      if (!files.has(file)) {
        return false;
      }

      const { checked } = runner(root, entry, gate, { files: [file], partial: true });

      if (checked === 0) {
        return false;
      }

      writable.push(file);

      return true;
    },
    apply() {
      if (writable.length > 0) {
        runner(root, entry, gate, { files: writable, partial: true, fix: true });
      }
    },
  };
};

/** @param {{root: string, config: Config, targets: Targets, peers: Peers}} workspace - Explicit fix scope. */
export const fixFiles = (workspace) => {
  const { root, config, targets } = workspace;

  const lintTools = config.lint.passes.flatMap((pass) => {
    const roots = pass.roots ?? config.roots;
    const files = targets.lint.filter((file) => covers(root, roots, file));

    return files.length > 0 ? [prepare("lint", pass, workspace, files)] : [];
  });

  const formatTools =
    targets.format.length > 0 ? [prepare("format", config.format, workspace, targets.format)] : [];

  const tools = [...lintTools, ...formatTools];

  for (const file of new Set([...targets.lint, ...targets.format])) {
    const results = tools.map((tool) => tool.check(file));

    if (!results.includes(true)) {
      throw new Error(`Neither Oxlint nor Oxfmt checked the explicitly selected file: ${file}`);
    }
  }

  for (const tool of tools) {
    tool.apply();
  }
};
