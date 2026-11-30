# Architecture guardrails implementation plan

**Goal:** Prevent mechanically identifiable architecture regressions before a coding agent finishes a feature.

**Architecture:** Extend the existing Strict Oxlint preset with explicit TypeScript export contracts and statically readable module loads. Add an opt-in Dependency Cruiser source-graph factory for declared module interfaces and dependency directions. Run this graph through the existing quality extension mechanism, separately from runtime-cycle analysis.

**Tech stack:** Existing pinned Oxlint, Dependency Cruiser, Zod, Node test runner, ESM/CJS package exports. No new dependency or framework policy.

**Source requirement:** The maintainer requested reusable enforceable rules inspired by [improve-codebase-architecture](https://github.com/mattpocock/skills/blob/main/skills/engineering/improve-codebase-architecture/SKILL.md). Its relevant goals are cohesive deep modules, small stable interfaces, locality, and testable seams. Semantic cohesion and the deletion test remain contextual review work.

## Global constraints

- Preserve the runtime graph's `tsPreCompilationDeps: false`. Type-only edges must not hide real runtime cycles.
- Include type-only imports in the boundary graph with `tsPreCompilationDeps: true`; this graph does not check cycles.
- Keep project-specific module names, literal paths, public entrypoints and dependency directions in consumer configuration.
- Reuse the current quality runner's mandatory `extensions` mechanism.
- Do not impose another file-size, dependency-count, framework or directory-layout policy.
- Preserve the public APIs and behavior of existing runtime presets.
- Do not duplicate the separately open no-reexports work in PR #17.
- Keep `CHANGELOG.md` and version changes with Release Please.

## Review focus

- Erased type imports, TypeScript aliases, literal dynamic imports and CommonJS must obey the same declared boundaries.
- A module must retain access to its own implementation; outside consumers can use only exact declared entrypoints.
- Similar directory names and regexp characters must not broaden a boundary accidentally.
- Invalid, overlapping or misspelled policy declarations must fail before scanning.
- A boundary failure in the installed package must fail the normal full quality check, not only a standalone command.

## Task 1: Export contracts and traceable imports

**Files:** `oxlint/strict.mjs`, `tests/strict-architecture.test.mjs`, `oxlint.policy.config.mjs`.

- [x] Add real Oxlint fixtures for missing versus explicit exported TypeScript contracts, inferred private helpers, contextually typed implementations, and JavaScript compatibility.
- [x] Add fixtures for computed versus literal CommonJS and ESM loads.
- [x] Observe failures before enabling the rules.
- [x] Enable `typescript/explicit-module-boundary-types` only for TypeScript files and `import/no-dynamic-require` with ESM coverage.
- [x] Keep exact-file exceptions for the package's intentional configuration loader and package-export audit.
- [x] Run the fixtures and package policy checks.

## Task 2: Declared module boundaries

**Files:** `dependency-cruiser/create-boundary-config.cjs`, its declaration and focused helpers, `tests/boundaries.test.mjs`.

**Interface:** `createBoundaryConfig({ baseDir?, modules: [{ name, path, entrypoints, dependsOn? }] })` returns a native Dependency Cruiser configuration.

- [x] Add real analyzer fixtures for interface imports, private imports, dependency directions, type-only references, aliases, source forms, alternate analysis roots, and invalid policies.
- [x] Observe failures before implementing the factory.
- [x] Generate explicit per-module private-import rules and optional dependency-direction rules.
- [x] Validate names, relative literal paths, disjoint roots, entrypoints and references to other module names.
- [x] Run the focused fixtures and retain existing cycle regression coverage.

## Task 3: Consumer integration and documentation

**Files:** `package.json`, `tests/consumer/types.ts`, `tests/consumer/architecture.mjs`, `scripts/check-package.mjs`, `README.md`, `docs/architecture-guardrails.md`.

- [x] Verify the new public package export, strict declaration and actual analyzer execution outside the checkout.
- [x] Exercise a configured boundary extension through `code-quality check`, including a failing boundary and a passing interface import.
- [x] Document adoption, exact public-entrypoint lint exceptions, defaults, migration impact and limits of static checks.
- [x] Run `pnpm verify` and a fresh independent code review.
- [x] Fix substantive review findings with regression tests and prepare the verified branch for a focused pull request against `main`.

## Validation evidence

Baseline: `pnpm verify` passed on `f8cf90758ecb5fdec70c93b3feb6ca8a78738fac`: 92 tests and the packed consumer. Local runtime: Node 24.22.3; host pnpm executable 11.25.0, while the repository declares pnpm 12.16.1. The frozen lockfile and exact tool dependency versions remain unchanged. CI must run the repository's declared package manager.

## Completed review corrections

- Deep-clone the shared analyzer options so customizing one boundary configuration cannot change the runtime preset or another consumer configuration.
- Reject stale, missing and symlinked module roots before graph construction; canonicalize the analysis directory.
- Validate conditional and fallback package-export targets against the declared public surface and module owner. Native integration tests reproduce private CommonJS and runtime targets hidden by another resolver condition, and now reject both.
- Preserve Node's legacy main fallback when the root exports field is null. A dedicated test failed before this correction and passes after it.

Final `pnpm verify` passed with Node 24.22.3 and pnpm 12.16.1: 146 tests, core/type-aware and policy lint, formatting, TypeScript, exported-file checks, plus the installed package and strict ESM/CommonJS consumers. The packed consumer demonstrates that a private type import fails the ordinary full quality check and that the corresponding public-interface import passes every gate. The frozen dependency lockfile is unchanged.
