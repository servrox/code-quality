# Commands and file selection

Run commands from the consumer repository after [installation](installation.md) and [configuration](configuration.md).

## Suite commands

| Root script | Scope |
| --- | --- |
| `quality:check` | All five tools and repo extensions, including source checkouts without Git |
| `quality:check:changed` | Git-selected files through Oxlint and Oxfmt |
| `quality:report` | Findings and coverage, including `--json` |
| `quality:fix` | Apply supported fixes in `all` by default, or select paths (`-- PATH...`) or a named scope (`--scope NAME`) |
| `quality:doctor` | Check manifest scripts, tool peers and configured paths |

## Fixing files

Run the full check before and after the fix. For a smaller fix, append paths or a configured scope:

```sh
pnpm run quality:check
pnpm run quality:fix
pnpm run quality:check
```

```sh
pnpm run quality:fix -- src/orders/ tests/orders.test.ts
pnpm run quality:fix --scope consultation
pnpm exec code-quality fix -- .
```

Paths are relative to the repository root. Directories expand recursively within the configured lint and format roots; overlapping selections run each file once per applicable lint pass. Native ignores, supported extensions and formatter language associations still apply. Dependency/VCS directories and symlink descendants are skipped. Default discovery also excludes common generated directories; explicit tool configurations control whether directories such as `src/build` are maintained. Missing paths, empty selections and directories with no supported, non-ignored files fail before edits. Explicit file targets retain their strict preflight. Configuration failures, parser failures and unclassified Oxlint diagnostics in any selected lint pass stop every fix before files are changed; ordinary lint and type-check findings still allow native fixes. Fixes run all applicable lint passes and formatting, then recheck the selection. Coding skills can choose the target and invoke this shared command.

Oxlint findings without source positions remain visible. File diagnostics without a rule code appear as `oxlint(unclassified-diagnostic)` and always fail the lint gate. Baselines cannot absorb them or Oxc parser diagnostics such as `TS(7059)`. Ordinary native type-check findings such as `typescript(TS2322)` remain eligible for reviewed baselines.

## Scopes

`--scope all` selects maintained lint and format files recursively from the repository root, just like `-- .`. A consumer-defined `scopes.all` takes precedence. The consumer-owned `scopes` map in `code-quality.config.mjs` accepts repo-relative file globs for recurring focused selections. Each pattern must select maintained source. Run `pnpm run quality:check --scope consultation` for a configured scope named `consultation`. Set `changedBase: "origin/main"` to use that branch's merge base with HEAD. An explicit `--base REF` compares against that ref.

The suite's maintained-source selection differs from the standalone Git-selected check below. In particular, an empty explicit fix selection fails before edits; an empty Git-selected check succeeds without launching tools.

## Git-selected checks

`code-quality-check` runs Oxlint and Oxfmt from the Git root and never applies fixes or refreshes the Git index. Both tools use the consumer's config discovery, supported file types, ignore rules, and language associations. With separate configs, pass `--oxlint-config <path>` and `--oxfmt-config <path>` (relative to the invoking directory). Lint warning limits apply to the complete selection.

| Scope | Files checked |
| --- | --- |
| `changed` (default) | Working-tree differences from `HEAD` or an explicit `--base <ref>`, plus non-ignored untracked files. Before the first commit, the default checks all tracked and non-ignored untracked working files. An explicit base must resolve to a commit. |
| `staged` | Files changed in the Git index. If a selected path also has unstaged changes or carries an `assume-unchanged` / `skip-worktree` flag, the command exits before checking to avoid checking different content from the one being committed. Clear those index flags before checking staged content. |
| `unstaged` | Working-tree differences from the index, plus non-ignored untracked files |
| `all` | Tracked files and non-ignored untracked files in the working tree |

Scopes select whole files and skip deleted paths, symlinks, and paths outside the checkout. Git pathspecs after `--` are relative to the Git root, including when invoked from a subdirectory. A check with no selected files succeeds without launching the tool. If a tool ignores every selected file or supports none of them, its check also succeeds without scanning other files.

Git selection compares file content without external diff or `textconv` display drivers, so those drivers cannot hide changes or write textconv caches. Selected filenames are passed literally to the tools, including names beginning with `!`.

```sh
pnpm exec code-quality-check --scope staged --check lint
pnpm exec code-quality-check --scope unstaged --check format
pnpm exec code-quality-check --scope changed --base "$(git merge-base HEAD origin/main)" -- apps packages
pnpm exec code-quality-check --scope all
```

Choose the base explicitly for branch or PR comparisons. Checks that need a full graph, such as dependency analysis and duplicate detection across unchanged files, have their own commands.

## Reports and CI

Run the full check in required CI after a frozen install. Valid reports can include failing findings. Use `quality:check` for the blocking exit status. Setup edits the manifest; explicitly import the shared presets into native configs and verify a representative rejecting case. A successful doctor check establishes configuration and tool coverage, not that every intended preset or framework rule is active. Keep compiler, framework and test checks as required extensions where appropriate.

For duplicate scans, use the [duplicate checking guide](duplicate-scanning.md). For reviewed migration debt, use [baselines](baselines.md).
