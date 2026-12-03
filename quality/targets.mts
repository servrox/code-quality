import { spawnSync } from "node:child_process";
import { globSync } from "node:fs";
import path from "node:path";

import { regularFiles, selectFiles } from "../check/git-files.mjs";
import type { Config } from "./config-types.mjs";
import { localPath } from "./config.mjs";
import { selectExplicitTargets } from "./directory-targets.mjs";
import { lintRoots } from "./lint-settings.mjs";

export interface Targets {
  lint: string[];
  format: string[];
  full: boolean;
  errors?: { name: "lint" | "format"; error: string }[];
}

interface Selection {
  mode: string;
  base?: string;
  scope?: string;
  paths: string[];
}

export const covers = (root: string, sources: string[], file: string): boolean =>
  sources.some((source) => {
    const relative = path.relative(path.resolve(root, source), path.resolve(root, file));

    return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  });

const globFiles = (root: string, pattern: string) => {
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

const selectArea = (root: string, config: Config, scope: string, sources: string[]) => {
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

const mergeBase = (root: string, ref: string) => {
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

const changedFiles = (root: string, config: Config, { base, paths }: Selection) => {
  const revision =
    base ?? (config.changedBase === undefined ? undefined : mergeBase(root, config.changedBase));

  return regularFiles(
    root,
    selectFiles({ root, scope: "changed", base: revision, pathspecs: paths })
  );
};

const selectCovered = (root: string, lint: string[], format: string[], files: string[]) => ({
  lint: [...new Set(files.filter((file) => covers(root, lint, file)))],
  format: [...new Set(files.filter((file) => covers(root, format, file)))],
  full: false,
});

export const selectTargets = (root: string, config: Config, selection: Selection): Targets => {
  const { mode, scope, paths } = selection;
  const lint = lintRoots(config);
  const format = config.format.roots ?? config.roots;

  if (mode === "changed") {
    return selectCovered(root, lint, format, changedFiles(root, config, selection));
  }

  if (scope === undefined && paths.length === 0) {
    return { lint, format, full: true };
  }

  const covered = (sources: string[], file: string) => covers(root, sources, file);

  if (scope === undefined) {
    return selectExplicitTargets(root, config, { mode, paths }, covered);
  }

  if (scope === "all" && !Object.hasOwn(config.scopes, scope)) {
    return selectExplicitTargets(root, config, { mode, paths: ["."] }, covered);
  }

  const files = selectArea(root, config, scope, [...lint, ...format]);

  return selectCovered(root, lint, format, files);
};
