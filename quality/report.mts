import { z } from "zod";

import type { Finding } from "../src/baseline-types.mjs";

const detailSchema = z.object({
  file: z.string(),
  rule: z.string(),
  message: z.string(),
  help: z.string().optional(),
});

const textSchema = z.string();

const displayLimit = 40;

const failedStatuses = new Set(["failed", "blocked"]);

export interface Gate {
  name: string;
  status: string;
  checked?: number;
  findings?: Finding[];
  regressions?: (Finding | string)[];
  error?: string;
  reason?: string;
  owner?: string;
  revisit?: string;
  stdout?: string;
  stderr?: string;
}

const printOutput = (output: string | undefined, print: typeof console.log) => {
  if (output !== undefined && output.trim().length > 0) {
    print(output.trim());
  }
};

const printNotes = ({ error, reason, owner, revisit, stdout, stderr }: Gate) => {
  if (error !== undefined) {
    console.error(error);
  }

  if (reason !== undefined) {
    console.log(
      `${reason} (owner: ${owner ?? "unspecified"}, revisit: ${revisit ?? "unspecified"})`
    );
  }

  printOutput(stdout, console.log);
  printOutput(stderr, console.error);
};

const printGate = (gate: Gate) => {
  const { name, status, checked, findings, regressions } = gate;
  const summary = [`${name}: ${status}`];

  if (checked !== undefined) {
    summary.push(`${checked} checked`);
  }

  if (findings !== undefined) {
    summary.push(`${findings.length} findings`);
  }

  if (regressions !== undefined) {
    summary.push(`${regressions.length} blocking`);
  }

  console.log(summary.join(" · "));
  printNotes(gate);
};

const printFinding = (finding: Finding | string) => {
  const parsed = detailSchema.safeParse(finding);

  if (parsed.success) {
    const { file, rule, message, help } = parsed.data;
    console.log(`  ${file} · ${rule} · ${message}`);

    if (help !== undefined) {
      console.log(`    ${help}`);
    }

    return;
  }

  const text = textSchema.safeParse(finding);
  console.log(`  ${text.success ? text.data : JSON.stringify(finding)}`);
};

const printFindings = (mode: string, gate: Gate) => {
  const items = mode === "report" && gate.name !== "duplicates" ? gate.findings : gate.regressions;

  for (const finding of (items ?? []).slice(0, displayLimit)) {
    printFinding(finding);
  }

  if (items !== undefined && items.length > displayLimit) {
    console.log("  View all findings with quality:report --json.");
  }
};

const printSummary = (ok: boolean, complete: boolean) => {
  if (!ok) {
    console.log("Quality checks failed.");
  } else if (complete) {
    console.log("Complete quality suite passed.");
  } else {
    console.log("Required checks passed with recorded coverage exceptions.");
  }
};

const reportStatus = (mode: string, gates: Gate[], full: boolean) => {
  const ok = gates.every(({ status }) => !failedStatuses.has(status));
  const complete = full && ok && gates.every(({ status }) => status !== "exception");
  const success = mode === "report" ? gates.every(({ status }) => status !== "blocked") : ok;

  return { ok, complete, success };
};

export const renderReport = ({
  mode,
  gates,
  full = false,
  json = false,
}: {
  mode: string;
  gates: Gate[];
  full?: boolean;
  json?: boolean;
}): number => {
  const { ok, complete, success } = reportStatus(mode, gates, full);

  if (json) {
    console.log(JSON.stringify({ mode, ok, complete, gates }));

    return success ? 0 : 1;
  }

  for (const gate of gates) {
    printGate(gate);
    printFindings(mode, gate);
  }

  if (full) {
    printSummary(ok, complete);
  }

  return success ? 0 : 1;
};
