import { format, lint } from "./analysis.mjs";
import { installedTool } from "./process.mjs";
import { entryFor } from "./suite.mjs";

/** @typedef {import("./config.mjs").Config} Config */
/** @typedef {import("./targets.mjs").Targets} Targets */
/** @typedef {Record<string, string>} Peers */

/** @typedef {"format" | "lint"} ToolName */

const runners = { format, lint };

/** @type {ToolName[]} */
const toolNames = ["lint", "format"];

/**
 * @param {ToolName} name - Tool to run.
 * @param {{root: string, config: Config, targets: Targets, peers: Peers}} workspace - Requested quality scope.
 */
const prepare = (name, { root, config, targets, peers }) => {
  const files = new Set(targets[name]);

  if (name === "lint" && config.lint.typeAware === true) {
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

      const { checked } = runner(root, entry, config[name], { files: [file], partial: true });

      if (checked === 0) {
        return false;
      }

      writable.push(file);

      return true;
    },
    apply() {
      if (writable.length > 0) {
        runner(root, entry, config[name], { files: writable, partial: true, fix: true });
      }
    },
  };
};

/** @param {{root: string, config: Config, targets: Targets, peers: Peers}} workspace - Explicit fix scope. */
export const fixFiles = (workspace) => {
  const tools = toolNames.flatMap((name) =>
    workspace.targets[name].length > 0 ? [prepare(name, workspace)] : []
  );

  for (const file of new Set([...workspace.targets.lint, ...workspace.targets.format])) {
    const results = tools.map((tool) => tool.check(file));

    if (!results.includes(true)) {
      throw new Error(`Neither Oxlint nor Oxfmt checked the explicitly selected file: ${file}`);
    }
  }

  for (const tool of tools) {
    tool.apply();
  }
};
