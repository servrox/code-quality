import { z } from "zod";

const detailSchema = z.object({ file: z.string(), rule: z.string(), message: z.string() });
const textSchema = z.string();

const displayLimit = 40;

const failedStatuses = new Set(["failed", "blocked"]);

/**
 * @typedef {{
 *   name: string, status: string, checked?: number, findings?: unknown[], regressions?: unknown[],
 *   error?: string, reason?: string, owner?: string, revisit?: string, stdout?: string, stderr?: string
 * }} Gate
 */

/** @param {string | undefined} output - Optional tool output. @param {typeof console.log} print - Output channel. */
const printOutput = (output, print) => {
  if (output !== undefined && output.trim().length > 0) {
    print(output.trim());
  }
};

/** @param {Gate} gate - Gate summary. */
const printNotes = ({ error, reason, owner, revisit, stdout, stderr }) => {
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

/** @param {Gate} gate - Gate summary. */
const printGate = (gate) => {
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

/** @param {unknown} finding - Finding from a checker. */
const printFinding = (finding) => {
  const parsed = detailSchema.safeParse(finding);

  if (parsed.success) {
    const { file, rule, message } = parsed.data;
    console.log(`  ${file} · ${rule} · ${message}`);

    return;
  }

  const text = textSchema.safeParse(finding);
  console.log(`  ${text.success ? text.data : JSON.stringify(finding)}`);
};

/** @param {string} mode - Requested operation. @param {Gate} gate - Gate result. */
const printFindings = (mode, gate) => {
  const items = mode === "report" && gate.name !== "duplicates" ? gate.findings : gate.regressions;

  for (const finding of (items ?? []).slice(0, displayLimit)) {
    printFinding(finding);
  }

  if (items !== undefined && items.length > displayLimit) {
    console.log("  View all findings with quality:report --json.");
  }
};

/** @param {boolean} ok - Whether required checks passed. @param {boolean} complete - Whether all checks ran. */
const printSummary = (ok, complete) => {
  if (!ok) {
    console.log("Quality checks failed.");
  } else if (complete) {
    console.log("Complete quality suite passed.");
  } else {
    console.log("Required checks passed with recorded coverage exceptions.");
  }
};

/** @param {string} mode - Requested operation. @param {Gate[]} gates - Gate results. @param {boolean} full - Whether this is a full check. */
const reportStatus = (mode, gates, full) => {
  const ok = gates.every(({ status }) => !failedStatuses.has(status));
  const complete = full && ok && gates.every(({ status }) => status !== "exception");
  const success = mode === "report" ? gates.every(({ status }) => status !== "blocked") : ok;

  return { ok, complete, success };
};

/** @param {{mode: string, gates: Gate[], full?: boolean, json?: boolean}} options - Report inputs. */
export const renderReport = ({ mode, gates, full = false, json = false }) => {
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
