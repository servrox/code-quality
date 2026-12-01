import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

import { z } from "zod";

import type { Finding } from "../src/baseline-types.mjs";
import { normalizeLint } from "../src/baseline.mjs";
import { unclassifiedLintRule } from "../src/lint-failures.mjs";
import type { LintPass as LintGate, Config } from "./config-types.mjs";
import { runTool, toolError } from "./process.mjs";

interface LintMeasurement {
  checked: number;
  findings: (Finding & {
    rawMessage: string;
    help: string | undefined;
    location: { line: number; column: number } | undefined;
  })[];
}

interface FormatMeasurement {
  checked: number;
  findings: Finding[];
}

type FormatGate = Config["format"];

interface Selection {
  files: string[];
  partial?: boolean;
  fix?: boolean;
}

const sourcePosition = z.object({ line: z.number(), column: z.number() });

const lintReport = z.object({
  diagnostics: z.array(
    z.object({
      filename: z.string().min(1),
      code: z.string().min(1).optional(),
      message: z.string(),
      help: z.string().optional(),
      labels: z
        .array(
          z.object({
            span: z.object({ line: z.number().nullish(), column: z.number().nullish() }).nullish(),
          })
        )
        .optional(),
    })
  ),
  number_of_files: z.number().int().nonnegative(),
});

const noFormatConfigMessage =
  "No config found, using defaults. Please add a config file or try `oxfmt --init` if needed.";

const operands = (files: string[]) => files.map((file) => `./${file}`);

const defaultIgnore = fileURLToPath(new URL("default.ignore", import.meta.url));

const defaultIgnorePatterns = readFileSync(defaultIgnore, "utf-8").trim().split("\n");

const oxcArgs = (gate: LintGate | FormatGate) => {
  const args = gate.config === undefined ? [] : ["--config", gate.config];

  if (gate.ignorePath !== undefined) {
    args.push("--ignore-path", gate.ignorePath);
  }

  if (gate.disableNestedConfig === true) {
    args.push("--disable-nested-config");
  }

  if (gate.threads !== undefined) {
    args.push("--threads", String(gate.threads));
  }

  return args;
};

const lintArgs = (gate: LintGate, selection: Selection) => {
  const args = [...oxcArgs(gate), "--deny-warnings", "--format", "json"];

  if (gate.config === undefined) {
    args.push(...defaultIgnorePatterns.map((pattern) => `--ignore-pattern=${pattern}`));
  }

  if (gate.typeAware === true) {
    args.push("--type-aware");
  }

  if (selection.partial === true) {
    args.push("--no-error-on-unmatched-pattern");
  }

  if (selection.fix === true) {
    args.push("--fix");
  }

  return [...args, "--", ...operands(selection.files)];
};

export const lint = (
  root: string,
  entry: string,
  gate: LintGate,
  selection: Selection
): LintMeasurement => {
  const result = runTool(root, "oxlint", entry, lintArgs(gate, selection));
  let payload: unknown;

  try {
    payload = JSON.parse(result.stdout);
  } catch {
    throw toolError("Oxlint", result);
  }

  const report = lintReport.parse(payload);
  const { diagnostics, number_of_files: checked } = report;

  if (result.status > 1 || (result.status !== 0 && diagnostics.length === 0)) {
    throw toolError("Oxlint", result);
  }

  if (selection.partial === true && checked === 0 && diagnostics.length === 0) {
    return { checked, findings: [] };
  }

  const classified = diagnostics.map((diagnostic) => ({
    ...diagnostic,
    code: diagnostic.code ?? unclassifiedLintRule,
  }));

  const findings = normalizeLint({ ...report, diagnostics: classified }).map((finding, index) => {
    const diagnostic = diagnostics[index];
    const location = sourcePosition.safeParse(diagnostic.labels?.[0]?.span).data;

    return { ...finding, rawMessage: diagnostic.message, help: diagnostic.help, location };
  });

  return { checked, findings };
};

const formatArgs = (root: string, gate: FormatGate, selection: Selection) => {
  const args = [...oxcArgs(gate), selection.fix === true ? "--write" : "--check"];

  if (gate.config === undefined) {
    const ignores = [".gitignore", ".prettierignore"].filter((file) =>
      existsSync(path.join(root, file))
    );

    args.push(...[...ignores, defaultIgnore].map((file) => `--ignore-path=${file}`));
  }

  if (selection.partial === true) {
    args.push("--no-error-on-unmatched-pattern");
  }

  return [...args, "--", ...operands(selection.files)];
};

const formatCount = (result: ReturnType<typeof runTool>, partial: boolean) => {
  const count = /\bon (?<count>\d+) files? using \d+ threads?\./u.exec(result.stdout);
  const checked = Number(count?.groups?.count ?? 0);

  if (result.status > 1 || (checked === 0 && (!partial || result.status !== 0))) {
    throw toolError("Oxfmt", result);
  }

  return checked;
};

export const format = (
  root: string,
  entry: string,
  gate: FormatGate,
  selection: Selection
): FormatMeasurement => {
  const output = runTool(root, "oxfmt", entry, formatArgs(root, gate, selection));

  const result = {
    status: output.status,
    stdout: stripVTControlCharacters(output.stdout),
    stderr: stripVTControlCharacters(output.stderr),
  };

  const checked = formatCount(result, selection.partial === true);
  const paths = [...result.stdout.matchAll(/^(?<file>.+) \(\d+(?:\.\d+)?ms\)$/gmu)];
  const stderr = result.stderr.trim();
  const hasError = stderr !== "" && (gate.config !== undefined || stderr !== noFormatConfigMessage);

  if (result.status !== 0 && (paths.length === 0 || hasError)) {
    throw toolError("Oxfmt", result);
  }

  const findings = paths.map((match) => ({
    file: match.groups?.file ?? match[0],
    rule: "format",
    message: "Run the formatter.",
    value: 1,
  }));

  return { checked, findings };
};
