import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

import { z } from "zod";

import { normalizeLint, unclassifiedLintRule } from "../src/baseline.mjs";
import { runTool, toolError } from "./process.mjs";

/** @typedef {import("./config.mjs").Config["lint"]} LintGate */
/** @typedef {import("./config.mjs").Config["format"]} FormatGate */
/** @typedef {{ files: string[], partial?: boolean, fix?: boolean }} Selection */

const sourcePosition = z.object({ line: z.number(), column: z.number() });

const lintReport = z.object({
  diagnostics: z.array(
    z.object({
      filename: z.string().min(1),
      code: z.string().min(1).optional(),
      message: z.string(),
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

/** @param {string[]} files - Paths relative to the repository. */
const operands = (files) => files.map((file) => `./${file}`);

const defaultIgnore = fileURLToPath(new URL("default.ignore", import.meta.url));

const defaultIgnorePatterns = readFileSync(defaultIgnore, "utf-8").trim().split("\n");

/** @param {LintGate | FormatGate} gate - Consumer Oxc settings. */
const oxcArgs = (gate) => {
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

/** @param {LintGate} gate - Consumer lint settings. @param {Selection} selection - Files and mode. */
const lintArgs = (gate, selection) => {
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

/** @param {string} root - Root directory. @param {string} entry - Installed bin. @param {LintGate} gate - Consumer lint settings. @param {Selection} selection - Files and mode. */
export const lint = (root, entry, gate, selection) => {
  const result = runTool(root, "oxlint", entry, lintArgs(gate, selection));
  const report = lintReport.parse(JSON.parse(result.stdout));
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

    return { ...finding, rawMessage: diagnostic.message, location };
  });

  return { checked, findings };
};

/** @param {string} root - Consumer root. @param {FormatGate} gate - Consumer format settings. @param {Selection} selection - Files and mode. */
const formatArgs = (root, gate, selection) => {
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

/** @param {ReturnType<typeof runTool>} result - Oxfmt subprocess result. @param {boolean} partial - An empty selection may be valid. */
const formatCount = (result, partial) => {
  const count = /\bon (?<count>\d+) files? using \d+ threads?\./u.exec(result.stdout);
  const checked = Number(count?.groups?.count ?? 0);

  if (result.status > 1 || (checked === 0 && (!partial || result.status !== 0))) {
    throw toolError("Oxfmt", result);
  }

  return checked;
};

/** @param {string} root - Root directory. @param {string} entry - Installed bin. @param {FormatGate} gate - Consumer format settings. @param {Selection} selection - Files and mode. */
export const format = (root, entry, gate, selection) => {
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
