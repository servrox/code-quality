import { z } from "zod";

import type { Finding } from "../src/baseline-types.mjs";
import { createBaseline, findRegressions } from "../src/baseline.mjs";
import type { Config } from "./config-types.mjs";
import { lintPassId } from "./lint-settings.mjs";

type LintSettings = Config["lint"];

export interface PassMeasurement {
  id: string;
  checked: number;
  findings: Finding[];
}

interface LintReport {
  passes?: PassMeasurement[];
}

const versionSchema = z.object({ version: z.number() });

const partitionedSchema = z.strictObject({
  version: z.literal(2),
  passes: z.record(z.string().min(1), z.unknown()),
});

const checkedBaseline = z.custom<ReturnType<typeof createBaseline>>((input) => {
  findRegressions([], input);

  return true;
});

const checkedPasses = z.record(z.string().min(1), checkedBaseline);

export const validateLintBaseline = (
  input: unknown,
  lint: LintSettings
): z.output<typeof checkedPasses> => {
  if (versionSchema.parse(input).version === 1) {
    if (lint.passes.length !== 1) {
      throw new Error(
        "A version 1 lint baseline cannot be used with multiple passes. Create and review a version 2 baseline."
      );
    }

    return { [lintPassId(lint.passes[0])]: checkedBaseline.parse(input) };
  }

  const { passes } = partitionedSchema.parse(input);

  return checkedPasses.parse(passes);
};

const measuredPasses = (report: LintReport) => {
  if (report.passes === undefined) {
    throw new Error("Lint baseline operations require measurements for each pass.");
  }

  return report.passes;
};

export const createLintBaseline = (
  report: LintReport,
  lint: LintSettings
):
  | ReturnType<typeof createBaseline>
  | { version: 2; passes: Record<string, ReturnType<typeof createBaseline>> } => {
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

export const findLintRegressions = (
  report: LintReport,
  input: unknown,
  lint: LintSettings
): ReturnType<typeof findRegressions> => {
  const baselines = validateLintBaseline(input, lint);

  return measuredPasses(report).flatMap(({ id, findings }) =>
    findRegressions(findings, Object.hasOwn(baselines, id) ? baselines[id] : createBaseline([]))
  );
};
