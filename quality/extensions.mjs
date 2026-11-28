import { runExtension } from "./process.mjs";
import { scripts } from "./setup.mjs";

/** @typedef {import("./manifest.mjs").Manifest} Manifest */

/** @param {Manifest} manifest - Consumer scripts. @param {string[]} names - Configured extension scripts. */
export const verifyExtensions = (manifest, names) => {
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

/** @param {string} root - Consumer root. @param {string[]} names - Validated scripts. @param {Manifest} manifest - Consumer manifest. */
export const extensionChecks = (root, names, manifest) =>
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
