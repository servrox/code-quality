/** Knip's JSON reporter omits processed files and configuration hints.
 *  @param {{ counters: { processed: number }, configurationHints?: { type: string, identifier: unknown, workspaceName?: string, reason?: string }[], write: (output: string) => void }} result - Reporter context.
 */
export default function reportCoverage({ counters, configurationHints = [], write }) {
  const hints = configurationHints.map((hint) => {
    const record = { type: hint.type, identifier: String(hint.identifier) };

    if (hint.workspaceName !== undefined) {
      record.workspaceName = hint.workspaceName;
    }

    if (hint.reason !== undefined) {
      record.reason = hint.reason;
    }

    return record;
  });

  write(JSON.stringify({ processed: counters.processed, configurationHints: hints }));
}
