import { z } from "zod";

import type { Finding } from "./baseline-types.mjs";

const diagnosticSchema = z.object({
  filename: z.string().min(1),
  code: z.string().regex(/^[\w-]+\([\w-]+\)$/u),
  message: z.string(),
});

const lintReportSchema = z.object({
  diagnostics: z.array(diagnosticSchema),
  number_of_files: z.number().int().positive(),
});

const knipEntrySchema = z.object({
  name: z.string().min(1),
  namespace: z.string().min(1).optional(),
});

// Export namespaces are consumer-local aliases; member/catalog namespaces are declared owners.
const knipExportRules = new Set(["exports", "types", "nsExports", "nsTypes"]);

const knipSymbolName = (entry: z.infer<typeof knipEntrySchema>, rule: string) =>
  entry.namespace === undefined || knipExportRules.has(rule)
    ? entry.name
    : `${entry.namespace}[${JSON.stringify(entry.name)}]`;

const knipReportSchema = z.object({
  issues: z.array(
    z
      .object({ file: z.string().min(1) })
      .catchall(z.array(z.union([knipEntrySchema, z.array(knipEntrySchema)])))
  ),
});

const identitySchema = z.tuple([z.string(), z.string(), z.string()]);

export const unclassifiedLintRule = "oxlint(unclassified-diagnostic)";

// Tool configuration failures and diagnostics without a rule cannot be code debt.
const lintFailures = new Map([
  [unclassifiedLintRule, "unclassified Oxlint diagnostics"],
  ["typescript(tsconfig-error)", "Oxlint configuration failures"],
]);

const baselineSchema = z
  .object({
    version: z.literal(1),
    entries: z.record(z.string(), z.array(z.number().nonnegative())),
  })
  .superRefine((baseline, context) => {
    for (const key of Object.keys(baseline.entries)) {
      const [file, rule, message] = identitySchema.parse(JSON.parse(key));
      const failure = lintFailures.get(rule);

      if (failure !== undefined) {
        context.addIssue({
          code: "custom",
          message: `Remove ${failure} entries before using a baseline: ${file}: ${message}`,
          path: ["entries", key],
        });
      }
    }
  });

// Uncountable syntax must be fixed or explicitly scoped in config, never grandfathered.
const countableSyntaxMessages = new Set([
  "Maximum 8 top-level functions per file.",
  "Maximum 5 explicit ESM exports per file.",
  "Maximum 5 properties in a CommonJS export object.",
]);

const numericRules = new Map([
  ["eslint(max-lines)", /too many lines \((?<metric>\d+)\)/u],
  ["eslint(max-lines-per-function)", /too many lines \((?<metric>\d+)\)/u],
  ["eslint(complexity)", /complexity of (?<metric>\d+)/u],
  ["sonarjs(cognitive-complexity)", /Complexity from (?<metric>\d+)/u],
  ["eslint(max-depth)", /nested too deeply \((?<metric>\d+)\)/u],
  ["eslint(max-params)", /too many parameters \((?<metric>\d+)\)/u],
  ["eslint(max-statements)", /too many statements \((?<metric>\d+)\)/u],
  ["eslint(max-nested-callbacks)", /nested callbacks \((?<metric>\d+)\)/u],
  ["eslint(max-classes-per-file)", /too many classes \((?<metric>\d+)\)/u],
]);

export const normalizeLint = (input: unknown): Finding[] => {
  const report = lintReportSchema.parse(input);

  return report.diagnostics.map(({ filename, code, message }) => {
    const match = numericRules.get(code)?.exec(message);

    let normalized = match
      ? message.replace(match[0], match[0].replace(match[1], "<value>"))
      : message;

    if (code.startsWith("sonarjs(")) {
      normalized = normalized.replaceAll(/\bon line \d+\b/gu, "on line <location>");
    }

    return {
      file: filename.replaceAll("\\", "/"),
      rule: code,
      message: normalized,
      value: match ? Number(match[1]) : 1,
    };
  });
};

export const normalizeKnip = (
  input: unknown,
  {
    configurationHints = [],
    configFile = "knip.json",
  }: {
    configurationHints?: unknown;
    configFile?: string;
  } = {}
): Finding[] => {
  const report = knipReportSchema.parse(input);

  const findings: Finding[] = [];

  for (const issue of report.issues) {
    const { file, ...categories } = issue;

    for (const [rule, entries] of Object.entries(categories)) {
      if (rule === "owners") {
        continue;
      }

      for (const entry of entries.flat()) {
        findings.push({
          file,
          rule: `knip/${rule}`,
          message: knipSymbolName(entry, rule),
          value: 1,
        });
      }
    }
  }

  return [...findings, ...normalizeKnipHints(configurationHints, configFile)];
};

const knipHintSchema = z.object({
  type: z.string().min(1),
  identifier: z.string().min(1),
  filePath: z.string().min(1).optional(),
  workspaceName: z.string().min(1).optional(),
  reason: z.string().min(1).optional(),
});

const normalizeKnipHints = (input: unknown, file: string): Finding[] =>
  z
    .array(knipHintSchema)
    .parse(input)
    .map((hint) => ({
      file: hint.filePath ?? file,
      rule: `knip/${hint.type}`,
      message: `${hint.workspaceName ?? "root"} ${hint.identifier}${hint.reason === undefined ? "" : ` (${hint.reason})`}`,
      value: 1,
    }));

const isUncountableSyntax = (finding: Finding) =>
  finding.rule === "modularity(no-reexports)" ||
  finding.rule === "modularity(no-pass-through-exports)" ||
  finding.rule === "modularity(no-uncountable-exports)" ||
  (finding.rule === "eslint-js(no-restricted-syntax)" &&
    !countableSyntaxMessages.has(finding.message));

const isAlwaysBlocking = (finding: Finding) =>
  lintFailures.has(finding.rule) || isUncountableSyntax(finding);

export const createBaseline = (findings: readonly Finding[]): z.output<typeof baselineSchema> => {
  const entries: Record<string, number[]> = {};

  for (const finding of findings) {
    const failure = lintFailures.get(finding.rule);

    if (failure !== undefined) {
      throw new Error(`Resolve ${failure} before baselining: ${finding.file}: ${finding.message}`);
    }

    if (isUncountableSyntax(finding)) {
      throw new Error(
        `Resolve uncountable module syntax before baselining: ${finding.file}: ${finding.message}`
      );
    }

    const key = JSON.stringify([finding.file, finding.rule, finding.message]);
    (entries[key] ??= []).push(finding.value);
  }

  return {
    version: 1,
    entries: Object.fromEntries(
      Object.entries(entries)
        .toSorted(([a], [b]) => a.localeCompare(b, "en"))
        .map(([key, values]) => [key, values.toSorted((a, b) => b - a)])
    ),
  };
};

export const findRegressions = (
  findings: readonly Finding[],
  input: unknown
): (Finding & { allowed: number })[] => {
  const baseline = baselineSchema.parse(input);
  const actual = createBaseline(findings.filter((finding) => !isAlwaysBlocking(finding)));

  const regressions = findings.flatMap((finding) =>
    isAlwaysBlocking(finding) ? [{ ...finding, allowed: 0 }] : []
  );

  for (const [key, values] of Object.entries(actual.entries)) {
    const budget = (baseline.entries[key] ?? []).toSorted((a, b) => b - a);
    const [file, rule, message] = identitySchema.parse(JSON.parse(key));

    for (const [index, value] of values.entries()) {
      if (index >= budget.length || value > budget[index]) {
        regressions.push({ file, rule, message, value, allowed: budget[index] ?? 0 });
      }
    }
  }

  return regressions;
};
