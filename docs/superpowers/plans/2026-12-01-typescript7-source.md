# TypeScript 7 Source Implementation Plan

> For agentic workers: use the execution and parallel dispatch skills already loaded for this session. The user authorized implementation; continue through verification and a reviewable pull request.

**Goal:** Build maintained source with stable TS7 and support directory fixes.

**Architecture:** Preserve package runtime paths through compiled `.mts`/`.cts` sources. Use the native TS7 CLI for project coverage. Keep the existing runner as the owner of target selection and multi-pass fixes.

**Tech stack:** Node 24.15+, pnpm 12.16.1, TypeScript 7.0.2, Oxc, node:test.

**Spec:** `../specs/2026-12-01-typescript7-source-design.md`.

## Global constraints

Preserve all existing rules, public exports, CLI paths and consumer compiler ownership. Keep tool-local TS6 compatibility visible. Publish no npm release. Generated outputs must not dirty git or leak TypeScript implementation into npm.

## Tasks

1. Add directory selection regressions, implement expansion and run target/fix tests.
2. Replace doctor compiler-API usage with native TS7 inspection, including config errors, project references and no-output regressions.
3. Migrate implementation, tools and tests to TypeScript. Add the build lifecycle, strict type checks, generated output ignores and artifact file selection.
4. Update examples and compatibility documentation. Verify the complete suite, release guards and packed consumer installation with stable TS7.
5. Review the integrated branch, address concrete findings, and open a PR with observed validation and the remaining upstream TS6 constraints.

## Review focus

Check folder traversal across symlinks and maintained roots; native ignore handling; no compiler output during doctor; project references and imported members; generated artifact completeness and stable ESM/CJS exports; source type safety; build ordering in CI and publish workflows; and stale generated outputs after a source file moves.
