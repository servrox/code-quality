import path from "node:path";

const relativeFile = (root: string, file: string | undefined) =>
  file === undefined || file === ""
    ? undefined
    : path.relative(root, path.resolve(root, file)).replaceAll("\\", "/");

export default function reportCoverage({
  cwd,
  configFilePath,
  counters,
  configurationHints = [],
  write,
}: {
  cwd: string;
  configFilePath?: string;
  counters: {
    processed: number;
  };
  configurationHints?: {
    type: string;
    identifier: unknown;
    workspaceName?: string;
    reason?: string;
    filePath?: string;
  }[];
  write: (output: string) => void;
}): void {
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
