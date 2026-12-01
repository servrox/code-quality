import { spawnSync } from "node:child_process";
import { globSync } from "node:fs";
import path from "node:path";

import { regularFiles, selectFiles } from "../check/git-files.mjs";
import { localPath, verifyPath } from "./config.mjs";
import { lintRoots } from "./lint-settings.mjs";

/** @typedef {import("./config.mjs").Config} Config */
/** @typedef {{lint: string[], format: string[], full: boolean}} Targets */
/** @typedef {{mode: string, base?: string, scope?: string, paths: string[]}} Selection */

/** @param {string} root - Repository directory. @param {string[]} sources - Source roots. @param {string} file - Relative source file. */
export const covers = (root, sources, file) =>
  sources.some((source) => {
    const relative = path.relative(path.resolve(root, source), path.resolve(root, file));

    return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  });

/** @param {string} root - Repository directory. @param {string} pattern - Named scope glob. */
const globFiles = (root, pattern) => {
  localPath(root, pattern);

  // Brace alternatives can express absolute paths or parent traversal inside a relative pattern.
  if (/(?:^|[\\/{,|()])\.\.(?:$|[\\/},|()])|[{,|()](?:[\\/]|[a-zA-Z]:)/u.test(pattern)) {
    throw new Error(`Expected a repository-relative source pattern: ${pattern}`);
  }

  const candidates = globSync(pattern, {
    cwd: root,
    withFileTypes: true,
    exclude: (entry) => entry.isSymbolicLink(),
  });

  return regularFiles(
    root,
    candidates
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const file = path.relative(root, path.resolve(root, entry.parentPath, entry.name));
        localPath(root, file);

        return file.split(path.sep).join("/");
      })
  );
};

/** @param {string} root - Repository directory. @param {Config} config - Quality configuration. @param {string} scope - Scope name. @param {string[]} sources - Maintained lint and format roots. */
const selectArea = (root, config, scope, sources) => {
  if (!Object.hasOwn(config.scopes, scope)) {
    throw new Error(`Unknown quality scope: ${scope}`);
  }

  return config.scopes[scope].flatMap((pattern) => {
    const matches = globFiles(root, pattern).filter((file) => covers(root, sources, file));

    if (matches.length === 0) {
      throw new Error(`No maintained files matched ${scope}: ${pattern}`);
    }

    return matches;
  });
};

/** @param {string} root - Git worktree. @param {string} ref - Changed check base. */
const mergeBase = (root, ref) => {
  const result = spawnSync("git", ["merge-base", "--", "HEAD", ref], {
    cwd: root,
    encoding: "utf-8",
  });

  const base = result.stdout?.trim();

  if (result.status !== 0 || base === undefined || base === "") {
    throw new Error(
      `Could not find the merge base for HEAD and ${ref}. Fetch the base ref or pass --base. ${result.stderr?.trim() ?? ""}`,
      {
        cause: result.error,
      }
    );
  }

  return base;
};

/** @param {string} root - Repository directory. @param {Config} config - Quality configuration. @param {Selection} selection - Selection options. */
const changedFiles = (root, config, { base, paths }) => {
  const revision =
    base ?? (config.changedBase === undefined ? undefined : mergeBase(root, config.changedBase));

  return regularFiles(
    root,
    selectFiles({ root, scope: "changed", base: revision, pathspecs: paths })
  );
};

/** @param {string} root - Repository directory. @param {string[]} lint - Lint roots. @param {string[]} format - Format roots. @param {string[]} files - Selected files. */
const selectCovered = (root, lint, format, files) => ({
  lint: [...new Set(files.filter((file) => covers(root, lint, file)))],
  format: [...new Set(files.filter((file) => covers(root, format, file)))],
  full: false,
});

/** @param {string} root - Repository directory. @param {string[]} sources - Maintained roots. @param {string} input - Explicit path. */
const explicitFile = (root, sources, input) => {
  const file = verifyPath(root, input, "explicit source file");

  if (!covers(root, sources, file)) {
    throw new Error(`Outside maintained source coverage: ${file}`);
  }

  return file;
};

/** @param {string} root - Repository directory. @param {Config} config - Quality configuration. @param {Selection} selection - Selection options. @returns {Targets} */
export const selectTargets = (root, config, selection) => {
  const { mode, scope, paths } = selection;
  const lint = lintRoots(config);
  const format = config.format.roots ?? config.roots;

  if (mode === "changed") {
    return selectCovered(root, lint, format, changedFiles(root, config, selection));
  }

  if (scope === undefined && paths.length === 0) {
    return { lint, format, full: true };
  }

  const sources = [...lint, ...format];

  const files =
    scope === undefined
      ? paths.map((file) => explicitFile(root, sources, file))
      : selectArea(root, config, scope, sources);

  return selectCovered(root, lint, format, files);
};
