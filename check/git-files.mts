import { spawnSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import path from "node:path";

export type Scope = "all" | "changed" | "staged" | "unstaged";

const git = (cwd: string, args: string[], successStatuses: number[] = [0]) => {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf-8",
    maxBuffer: 32 * 1024 * 1024,
  });

  if (result.error !== undefined) {
    throw result.error;
  }

  if (result.status === null || !successStatuses.includes(result.status)) {
    throw new Error(result.stderr.trim() || "Git did not complete.");
  }

  return result.stdout;
};

export const repositoryRoot = (cwd: string): string =>
  git(cwd, ["rev-parse", "--show-toplevel"]).slice(0, -1);

const pathsFrom = (output: string) => output.split("\0").filter((file) => file !== "");

const baseCommit = (root: string, base: string | undefined) => {
  const revision = git(
    root,
    [
      "rev-parse",
      "--verify",
      ...(base === undefined ? ["--quiet"] : []),
      "--end-of-options",
      `${base ?? "HEAD"}^{commit}`,
    ],
    base === undefined ? [0, 1] : [0]
  ).trim();

  return revision === "" ? undefined : revision;
};

// Numstat compares contents even with external diff drivers disabled, avoiding
// stat-only changes without refreshing the index. Renames stay disabled so each
// NUL-delimited record contains two counts followed by one literal path.

const changed = (root: string, args: string[], pathspecs: string[], includeDeleted = false) =>
  pathsFrom(
    git(
      root,
      [
        "-c",
        "diff.autoRefreshIndex=false",
        "diff",
        "--no-renames",
        "--no-ext-diff",
        "--no-textconv",
        "--numstat",
        "--exit-code",
        ...(includeDeleted ? [] : ["--diff-filter=ACMTU"]),
        "-z",
        ...args,
        "--",
        ...pathspecs,
      ],
      [0, 1]
    )
  ).map((record) => record.split("\t").slice(2).join("\t"));

const requireIndexContent = (root: string, staged: string[], pathspecs: string[]) => {
  const hidden = new Set(
    pathsFrom(git(root, ["ls-files", "-v", "-z", "--", ...pathspecs]))
      .filter((entry) => /^[a-zS] /u.test(entry))
      .map((entry) => entry.slice(2))
  );

  const flagged = staged.filter((file) => hidden.has(file));

  if (flagged.length > 0) {
    const files = flagged.map((file) => JSON.stringify(file)).join(", ");

    throw new Error(
      `Cannot verify staged content for paths marked assume-unchanged or skip-worktree: ${files}. Clear these index flags before checking staged content.`
    );
  }

  const unstaged = new Set(changed(root, [], pathspecs, true));

  const mismatches = staged.filter((file) => unstaged.has(file));

  if (mismatches.length > 0) {
    const files = mismatches.map((file) => JSON.stringify(file)).join(", ");

    throw new Error(
      `Staged paths also have unstaged changes: ${files}. Use --scope changed to check the working copy, or make the index and working copy agree for these paths.`
    );
  }
};

export const selectFiles = ({
  root,
  scope,
  base,
  pathspecs,
}: {
  root: string;
  scope: Scope;
  base?: string;
  pathspecs: string[];
}): string[] => {
  const revision = scope === "changed" ? baseCommit(root, base) : undefined;

  if (scope === "all" || (scope === "changed" && revision === undefined)) {
    return pathsFrom(
      git(root, [
        "ls-files",
        "--cached",
        "--others",
        "--exclude-standard",
        "-z",
        "--",
        ...pathspecs,
      ])
    );
  }

  if (scope === "staged") {
    const staged = changed(root, ["--cached"], pathspecs);

    requireIndexContent(root, staged, pathspecs);

    return staged;
  }

  const untracked = pathsFrom(
    git(root, ["ls-files", "--others", "--exclude-standard", "-z", "--", ...pathspecs])
  );

  return [...changed(root, revision === undefined ? [] : [revision], pathspecs), ...untracked];
};

export const regularFiles = (root: string, files: string[]): string[] => {
  const canonicalRoot = realpathSync(root);

  return [...new Set(files)]
    .filter((file) => {
      const candidate = path.resolve(root, file);
      let directory = canonicalRoot;

      for (const component of file.split("/").slice(0, -1)) {
        directory = path.join(directory, component);

        if (lstatSync(directory, { throwIfNoEntry: false })?.isDirectory() !== true) {
          return false;
        }
      }

      return (
        lstatSync(candidate, { throwIfNoEntry: false })?.isFile() === true &&
        realpathSync(candidate).startsWith(canonicalRoot + path.sep)
      );
    })
    .toSorted();
};
