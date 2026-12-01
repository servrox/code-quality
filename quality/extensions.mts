import type { Manifest } from "./manifest.mjs";
import { runExtension } from "./process.mjs";
import { scripts } from "./setup.mjs";

type ExtensionResult =
  | { name: string; status: string; exitCode: number; stdout: string; stderr: string }
  | { name: string; status: string; error: string };

export const verifyExtensions = (manifest: Manifest, names: string[]): void => {
  const seen = new Set();

  for (const name of names) {
    if (
      Object.hasOwn(scripts, name) ||
      seen.has(name) ||
      manifest.scripts?.[name]?.trim() === undefined ||
      manifest.scripts[name].trim() === ""
    ) {
      throw new Error(`Missing, recursive, or duplicate quality extension: ${name}`);
    }

    seen.add(name);
  }
};

export const extensionChecks = (
  root: string,
  names: string[],
  manifest: Manifest
): ExtensionResult[] =>
  names.map((name) => {
    try {
      const { status, stdout, stderr } = runExtension(root, name, manifest);

      return {
        name: `extension:${name}`,
        status: status === 0 ? "passed" : "failed",
        exitCode: status,
        stdout,
        stderr,
      };
    } catch (error) {
      return {
        name: `extension:${name}`,
        status: "blocked",
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });
