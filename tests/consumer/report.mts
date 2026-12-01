import assert from "node:assert/strict";

import { z } from "zod";

const gateSchema = z.object({
  name: z.string(),
  status: z.string(),
  findings: z.array(z.object({ file: z.string(), rule: z.string() })).default([]),
  passes: z.array(z.object({ id: z.string(), checked: z.number() })).default([]),
  error: z.string().optional(),
  stdout: z.string().default(""),
  stderr: z.string().default(""),
});

const reportSchema = z.object({
  ok: z.boolean(),
  complete: z.boolean(),
  gates: z.array(gateSchema),
});

export const parseReport = (output: string) => reportSchema.parse(JSON.parse(output));

export const gateNamed = (report: z.output<typeof reportSchema>, name: string) => {
  const gate = report.gates.find((candidate) => candidate.name === name);
  assert.ok(gate, `Missing ${name} gate in ${JSON.stringify(report)}`);
  return gate;
};
