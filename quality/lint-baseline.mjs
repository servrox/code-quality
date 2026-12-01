import { z } from "zod";

import { createBaseline, findRegressions } from "../src/baseline.mjs";
import { lintPassId } from "./lint-settings.mjs";

/** @typedef {import("./config.mjs").Config["lint"]} LintSettings */
/** @typedef {import("../src/baseline.mjs").Finding} Finding */
/** @typedef {{id: string, checked: number, findings: Finding[]}} PassMeasurement */
/** @typedef {{passes?: PassMeasurement[]}} LintReport */

const versionSchema = z.object({ version: z.number() });

const partitionedSchema = z.strictObject({
  version: z.literal(2),
  passes: z.record(z.string().min(1), z.unknown()),
});

/** @param {unknown} input - Stored lint baseline. @param {LintSettings} lint - Configured passes. @returns {Record<string, unknown>} */
export const validateLintBaseline = (input, lint) => {
  if (versionSchema.parse(input).version === 1) {
    if (lint.passes.length !== 1) {
      throw new Error(
        "A version 1 lint baseline cannot be used with multiple passes. Create and review a version 2 baseline."
      );
    }

    findRegressions([], input);

    return { [lintPassId(lint.passes[0])]: input };
  }

  const { passes } = partitionedSchema.parse(input);

  for (const baseline of Object.values(passes)) {
    findRegressions([], baseline);
  }

  return passes;
};

/** @param {LintReport} report - A lint measurement retaining each pass. */
const measuredPasses = (report) => {
  if (report.passes === undefined) {
    throw new Error("Lint baseline operations require measurements for each pass.");
  }

  return report.passes;
};

/** @param {LintReport} report - Current per-pass findings. @param {LintSettings} lint - Configured passes. */
export const createLintBaseline = (report, lint) => {
  const passes = measuredPasses(report);

  if (lint.passes.length === 1) {
    return createBaseline(passes.flatMap(({ findings }) => findings));
  }

  return {
    version: 2,
    passes: Object.fromEntries(
      passes
        .toSorted((left, right) => left.id.localeCompare(right.id, "en"))
        .map(({ id, findings }) => [id, createBaseline(findings)])
    ),
  };
};

/** @param {LintReport} report - Current per-pass findings. @param {unknown} input - Stored lint baseline. @param {LintSettings} lint - Configured passes. */
export const findLintRegressions = (report, input, lint) => {
  const baselines = validateLintBaseline(input, lint);

  return measuredPasses(report).flatMap(({ id, findings }) =>
    findRegressions(findings, Object.hasOwn(baselines, id) ? baselines[id] : createBaseline([]))
  );
};
