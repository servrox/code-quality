# TypeScript 7 source and directory fixes

## Goal

Maintain the package implementation in TypeScript, build it with stable TypeScript 7.0.2, and allow `code-quality fix -- <directory>` to select a complete maintained subtree. Consumer projects keep ownership of their compiler versions.

## Design

- Keep the published ESM/CJS entrypoints and package exports stable. Maintain `.mts`/`.cts` sources and compile their `.mjs`/`.cjs` counterparts before tests and packing. Generated JavaScript is ignored by git and source linting.
- Type-check maintained implementation and test helpers with TS7 in strict mode. The npm artifact contains executable JavaScript, declarations and runtime assets; it does not depend on Node stripping TypeScript inside node_modules.
- Use the package-owned TS7 CLI for doctor project membership. Native compiler resolution handles JSONC, extends, references and imported files without the removed JavaScript compiler API. Inspection must never emit project output.
- Expand explicit directories recursively, constrain selection to maintained roots, deduplicate overlaps and preserve native lint/format ignore behavior. Reject invalid selections before applying edits. Named scopes continue working.
- Preserve existing lint and architecture checks. Dependency Cruiser 18.9.0 still needs a tool-local TS6 API with stable TS7.0; its native API support starts at TS7.1. SonarJS 4.2.3 also requires TypeScript below 6.1. These upstream constraints prevent a completely TS6-free tree without changing the toolchain.

## Validation

Directory regression tests exercise recursion, overlapping paths, ignored files, scope boundaries and symlink protection. Doctor tests exercise native project membership and absence of emitted files. The complete package verification and packed consumer tests must pass, including the unchanged architecture checks.

## Scope

Changes belong to `servrox/code-quality`. No consumer compiler downgrade, beta compiler, npm release, authentication flow or change to `agent-skills` is needed.
