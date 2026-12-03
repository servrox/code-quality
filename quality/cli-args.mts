import type { ParseArgsConfig } from "node:util";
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

type Mode = z.infer<typeof modeSchema>;

export type Command = z.infer<typeof flagsSchema> & {
  mode: Mode;
  paths: string[];
};

type Invocation =
  | Command
  | {
      mode: "help";
    }
  | {
      mode: "version";
    };

const options: Record<Mode, NonNullable<ParseArgsConfig["options"]>> = {
  baseline: {},
  changed: { base: { type: "string" }, json: { type: "boolean" } },
  check: { json: { type: "boolean" }, scope: { type: "string" } },
  doctor: { json: { type: "boolean" } },
  fix: { scope: { type: "string" } },
  repair: { apply: { type: "boolean" } },
  report: { json: { type: "boolean" }, scope: { type: "string" } },
  setup: { apply: { type: "boolean" } },
};

const validateFix = (
  mode: Command["mode"],
  paths: string[],
  scope: string | undefined,
  first: string | undefined
) => {
  if (mode === "fix" && scope === undefined && (paths.length === 0 || first !== "--")) {
    throw new Error(
      "Select explicit files/directories or a named scope: code-quality fix -- PATH... or code-quality fix --scope NAME"
    );
  }
};

const validateCommand = ({ mode, paths, scope }: Command, first: string | undefined) => {
  if (["setup", "repair", "doctor"].includes(mode) && paths.length !== 0) {
    throw new Error(`${mode} does not accept source paths.`);
  }

  if (scope !== undefined && paths.length > 0) {
    throw new Error("Select a named scope or explicit files/directories.");
  }

  validateFix(mode, paths, scope, first);
};

// An explicit path selection replaces the scope prepended by the generated fix script.
const fixSelectionArgs = (args: string[]) =>
  args[0] === "--scope" && args[1] === "all" && args[2] === "--" ? args.slice(2) : args;

export const parseCommand = ([name, ...args]: string[]): Invocation => {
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
  const selectionArgs = mode === "fix" ? fixSelectionArgs(args) : args;

  const { values, positionals } = parseArgs({
    args: selectionArgs,
    options: options[mode],
    allowPositionals: true,
  });

  const command = { ...flagsSchema.parse(values), mode, paths: positionals };

  validateCommand(command, selectionArgs[0]);

  return command;
};

export const parseBaseline = (paths: string[]): z.output<typeof baselineSchema> => {
  const parsed = baselineSchema.safeParse(paths);

  if (!parsed.success) {
    throw new Error(
      "Usage: code-quality baseline create|prune lint|deadcode|duplicates|architecture"
    );
  }

  return parsed.data;
};
