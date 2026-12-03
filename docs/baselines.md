# Baselines and migration

Use the zero-findings gate by default. Baselines require an explicitly approved migration exception; they do not turn configuration or process failures into accepted debt.

## Existing findings

Use the zero-findings gate by default and fix findings within the authorized scope. Reuse an existing owner decision when it approves a measured migration baseline. To capture eligible debt, explicitly configure a `baseline` path on lint, deadcode, duplicates or architecture. Run `pnpm exec code-quality baseline create lint` for lint and review the resulting diff before adoption. Use `baseline prune lint` to make fixes permanent. These commands accept `deadcode`, `duplicates` or `architecture` as well. Keep unclassifiable findings, invalid TypeScript configuration and process failures blocking; they cannot become migration debt. Duplicate baselines track clone fingerprints and retain a total limit, which defaults to 3% when a baseline is configured. Specify a justified `threshold` if the accepted migration requires another limit. Zero duplicates is the default without a baseline.

Standalone duplicate baseline commands are documented in [Duplicate checks](duplicate-scanning.md#approved-migration-baseline).

## Helpers

`normalizeLint` validates Oxlint JSON; `normalizeKnip` validates Knip 6 JSON and accepts optional `{ configurationHints, configFile }` context. Configuration hints become findings, so an ignore or workspace pattern that matches nothing fails the dead-code gate. Existing one-argument calls remain valid. `createBaseline` groups findings by file, rule and normalized message. `findRegressions` compares the current values with committed allowances. Uncountable module syntax is reported with an allowance of zero alongside other regressions. Baseline creation rejects that syntax.

## Lint baseline identity

The quality CLI stores multi-pass lint baselines in a version 2 envelope, partitioned by pass identity. Allowances from one pass cannot cover new findings in another. Existing version 1 baselines remain supported for a single pass; adding multiple passes requires a newly created and reviewed baseline, preferably at a new path. A pooled version 1 baseline is rejected for multiple passes. Named-scope fixes and reports use the same approved baseline policy as explicit-file fixes and reports; selected checks retain their stricter behavior.

Lint allowances identify a file, rule and normalized message, with count/value budgets within each pass. They do not fingerprint a unique code occurrence: replacing a finding with an indistinguishable one can reuse its allowance. Review the diff as well as the gate.

## Migration and rule identities

The binding-aware Modularity rules now report function budgets as `modularity(max-top-level-functions)`, export budgets as `modularity(max-exports)`, and uncountable CommonJS syntax as `modularity(no-uncountable-exports)`. These findings formerly used `eslint-js(no-restricted-syntax)`. Existing numeric allowances are not migrated automatically; review actual findings when upgrading. Uncountable syntax remains blocking under both old and new identities. Overload signatures and merged declarations share the budget for their distinct public name, and local runtime bindings of `module`, `exports`, `Object` or `Reflect` do not imply CommonJS globals. Transparent TypeScript assertions, `satisfies` and non-null wrappers preserve export and function counts; each function in a grouped variable declaration consumes its own slot.

## Knip identities

Knip member and catalog identities retain their declared owner, for example `First["Unused"]`; an allowance for one enum, namespace or catalog cannot cover a same-named member in another. Export/type identities use the declaration's name: their reported namespace is a consumer-local import alias, so changing that alias does not change the budget.

## Regression rules

- New groups or occurrences fail.
- Increased numeric metrics fail even when the diagnostic count stays constant.
- Source-line movement in supported Sonar messages is normalized.
- Within an identical group, metrics are compared in descending order.
- Improvements become permanent when the consumer prunes and commits its baseline.
- Uncountable module syntax cannot be grandfathered; fix it or scope a deliberate entrypoint exception in the project.
- Missing, malformed or unclassified reports fail closed.

Baseline storage, command orchestration and migration approval remain with each consumer. Native jscpd/Dependency Cruiser baselines likewise stay project-local.

See [command diagnostics](commands.md#fixing-files) for parser and unclassified failures that remain blocking, and [TypeScript coverage](configuration.md#type-aware-linting-and-typescript-coverage) for doctor behavior.
