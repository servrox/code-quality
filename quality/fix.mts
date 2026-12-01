import { lintFailure } from "../src/lint-failures.mjs";
import { format, lint } from "./analysis.mjs";
import type { Config, LintPass } from "./config-types.mjs";
import { lintPassTypeAware, selectLintPasses } from "./lint-settings.mjs";
import { installedTool } from "./process.mjs";
import { entryFor } from "./suite.mjs";
import { supportedFormatFiles, supportedLintFiles } from "./supported-files.mjs";
import type { Targets } from "./targets.mjs";
import { covers } from "./targets.mjs";

type Peers = Record<string, string>;

type ToolName = "format" | "lint";

interface PreparedTool {
  check: (file: string) => boolean;
  apply: () => void;
}

const runners = { format, lint };

const verifyLintPreflight = ({ checked, findings }: ReturnType<typeof lint>, expected: number) => {
  for (const finding of findings) {
    const failure = lintFailure(finding.rule);

    if (failure !== undefined) {
      const detail = finding.help === undefined ? "" : `\n${finding.help}`;

      throw new Error(
        `Resolve ${failure} before fixing files: ${finding.file}: ${finding.rawMessage}${detail}`
      );
    }
  }

  if (checked !== expected) {
    throw new Error(`Oxlint discovered ${expected} files, but preflight checked ${checked}.`);
  }
};

const prepare = (
  name: ToolName,
  gate: LintPass | Config["format"],
  {
    root,
    peers,
  }: {
    root: string;
    peers: Peers;
  },
  selected: string[]
): PreparedTool => {
  const files = [...new Set(selected)];
  const entry = entryFor(name, peers);

  const runner = runners[name];

  const writable = new Set(
    name === "lint"
      ? supportedLintFiles(root, entry, gate, files)
      : supportedFormatFiles(root, entry, gate, files)
  );

  if (name === "lint" && writable.size > 0 && lintPassTypeAware(root, entry, gate)) {
    installedTool("oxlint-tsgolint", peers["oxlint-tsgolint"]);
  }

  if (name === "lint") {
    // Discovery does not execute rules or load every plugin. Validate the entire pass before writes.
    verifyLintPreflight(lint(root, entry, gate, { files, partial: true }), writable.size);
  }

  return {
    check: (file: string): boolean => writable.has(file),
    apply(): void {
      if (writable.size > 0) {
        runner(root, entry, gate, { files: [...writable], partial: true, fix: true });
      }
    },
  };
};

export const fixFiles = (workspace: {
  root: string;
  config: Config;
  targets: Targets;
  peers: Peers;
}): void => {
  const { root, config, targets } = workspace;

  if (targets.errors !== undefined && targets.errors.length > 0) {
    throw new Error(targets.errors.map(({ error }) => error).join("\n"));
  }

  const selected = selectLintPasses(config, targets, (roots, file) => covers(root, roots, file));
  const lintTools = selected.map(({ pass, files }) => prepare("lint", pass, workspace, files));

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
