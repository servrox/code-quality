import path from "node:path";

/** @param {string} root - Consumer root. @param {string | undefined} file - Knip's source path. */
const relativeFile = (root, file) =>
  file === undefined || file === ""
    ? undefined
    : path.relative(root, path.resolve(root, file)).replaceAll("\\", "/");

/** Knip's JSON reporter omits processed files and configuration hints.
 *  @param {{ cwd: string, configFilePath?: string, counters: { processed: number }, configurationHints?: { type: string, identifier: unknown, workspaceName?: string, reason?: string, filePath?: string }[], write: (output: string) => void }} result - Reporter context.
 */
export default function reportCoverage({
  cwd,
  configFilePath,
  counters,
  configurationHints = [],
  write,
}) {
  const hints = configurationHints.map((hint) => ({
    type: hint.type,
    identifier: String(hint.identifier),
    workspaceName: hint.workspaceName,
    reason: hint.reason,
    filePath: relativeFile(cwd, hint.filePath),
  }));

  write(
    JSON.stringify({
      processed: counters.processed,
      configFilePath: relativeFile(cwd, configFilePath),
      configurationHints: hints,
    })
  );
}
