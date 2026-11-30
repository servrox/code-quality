import { parseArgs } from "node:util";

import { z } from "zod";

const modeSchema = z.enum([
  "check",
  "changed",
  "report",
  "fix",
  "doctor",
  "setup",
  "repair",
  "baseline",
]);

const baselineSchema = z.tuple([
  z.enum(["create", "prune"]),
  z.enum(["lint", "deadcode", "duplicates", "architecture"]),
]);

const flagsSchema = z.object({
  apply: z.boolean().optional(),
  base: z.string().optional(),
  json: z.boolean().optional(),
  scope: z.string().optional(),
});

/** @typedef {z.infer<typeof modeSchema>} Mode */
/** @typedef {z.infer<typeof flagsSchema> & { mode: Mode, paths: string[] }} Command */
/** @typedef {Command | { mode: "help" } | { mode: "version" }} Invocation */

/** @type {Record<Mode, NonNullable<import("node:util").ParseArgsConfig["options"]>>} */
const options = {
  baseline: {},
  changed: { base: { type: "string" }, json: { type: "boolean" } },
  check: { json: { type: "boolean" }, scope: { type: "string" } },
  doctor: { json: { type: "boolean" } },
  fix: { scope: { type: "string" } },
  repair: { apply: { type: "boolean" } },
  report: { json: { type: "boolean" }, scope: { type: "string" } },
  setup: { apply: { type: "boolean" } },
};

/** @param {Command["mode"]} mode - Requested operation. @param {string[]} paths - Explicit files. @param {string | undefined} scope - Named scope. @param {string | undefined} first - First raw argument. */
const validateFix = (mode, paths, scope, first) => {
  if (mode === "fix" && scope === undefined && (paths.length === 0 || first !== "--")) {
    throw new Error(
      "Select explicit files or a named scope: code-quality fix -- FILE... or code-quality fix --scope NAME"
    );
  }
};

/** @param {Command} command - Parsed operation. @param {string | undefined} first - First raw argument. */
const validateCommand = ({ mode, paths, scope }, first) => {
  if (["setup", "repair", "doctor"].includes(mode) && paths.length !== 0) {
    throw new Error(`${mode} does not accept source paths.`);
  }

  if (scope !== undefined && paths.length > 0) {
    throw new Error("Select a named scope or explicit files.");
  }

  validateFix(mode, paths, scope, first);
};

/** @param {string[]} parameters - Arguments after the binary. @returns {Invocation} */
export const parseCommand = ([name, ...args]) => {
  if (name === undefined || ["--help", "-h"].includes(name) || args[0] === "--help") {
    return { mode: "help" };
  }

  if (name === "--version") {
    return { mode: "version" };
  }

  const parsed = modeSchema.safeParse(name);

  if (!parsed.success) {
    throw new Error(`Unknown code-quality command: ${name}`);
  }

  const mode = parsed.data;

  const { values, positionals } = parseArgs({
    args,
    options: options[mode],
    allowPositionals: true,
  });

  const command = { ...flagsSchema.parse(values), mode, paths: positionals };

  validateCommand(command, args[0]);

  return command;
};

/** @param {string[]} paths - Baseline operation and gate. */
export const parseBaseline = (paths) => {
  const parsed = baselineSchema.safeParse(paths);

  if (!parsed.success) {
    throw new Error(
      "Usage: code-quality baseline create|prune lint|deadcode|duplicates|architecture"
    );
  }

  return parsed.data;
};
