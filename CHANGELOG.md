# Changelog

## [0.6.0](https://github.com/servrox/code-quality/compare/v0.5.0...v0.6.0) (2026-12-03)


### Features

* add a default scope for quality fixes ([#25](https://github.com/servrox/code-quality/issues/25)) ([b847495](https://github.com/servrox/code-quality/commit/b8474956e8a14fcaa6ebee3d94b4ed9e5c095ea4))

## [0.5.0](https://github.com/servrox/code-quality/compare/v0.4.0...v0.5.0) (2026-12-01)


### Features

* support directory fixes and migrate source to TypeScript 7 ([#22](https://github.com/servrox/code-quality/issues/22)) ([31bc25f](https://github.com/servrox/code-quality/commit/31bc25fbaa794f4753dadb37248bb2582d70f90d))


### Bug Fixes

* close lint baseline gaps and correct policy coverage ([#23](https://github.com/servrox/code-quality/issues/23)) ([24abd2b](https://github.com/servrox/code-quality/commit/24abd2bcccf437d45062d062ad540d061ec39b8c))
* isolate coverage compiler from consumer TypeScript ([#21](https://github.com/servrox/code-quality/issues/21)) ([f9a5b78](https://github.com/servrox/code-quality/commit/f9a5b78512184f827a23145143d2416ca33f68c0))

## [0.4.0](https://github.com/servrox/code-quality/compare/v0.3.1...v0.4.0) (2026-12-01)


### Features

* check every lint pass and report configuration gaps ([#19](https://github.com/servrox/code-quality/issues/19)) ([571aa84](https://github.com/servrox/code-quality/commit/571aa849f68559e530640d3d2483ff5ec081f993))
* enforce deep-module interfaces and preserve Oxlint diagnostics ([#17](https://github.com/servrox/code-quality/issues/17)) ([a730642](https://github.com/servrox/code-quality/commit/a73064228d1bfc26044f85d06947d2d9469f99cc))
* enforce module boundaries and explicit public contracts ([#18](https://github.com/servrox/code-quality/issues/18)) ([4f439c3](https://github.com/servrox/code-quality/commit/4f439c31a659022c0ef7457772c8c38c8aa666ae))

## [0.3.1](https://github.com/servrox/code-quality/compare/v0.3.0...v0.3.1) (2026-11-29)


### Bug Fixes

* run quality checks with defaults when config is absent ([#15](https://github.com/servrox/code-quality/issues/15)) ([a381464](https://github.com/servrox/code-quality/commit/a381464248eaed7c6d36c56297843d3fc2d2842a))

## [0.3.0](https://github.com/servrox/code-quality/compare/v0.2.0...v0.3.0) (2026-11-28)

### Features

- add a shared code quality suite ([#13](https://github.com/servrox/code-quality/issues/13)) ([c36f81b](https://github.com/servrox/code-quality/commit/c36f81b249e6e6c71923dd794276082d004a407c))

## [0.2.0](https://github.com/servrox/code-quality/compare/v0.1.0...v0.2.0) (2026-11-27)

### Features

- add Git-scoped quality checks ([#11](https://github.com/servrox/code-quality/issues/11)) ([32fdaed](https://github.com/servrox/code-quality/commit/32fdaedf1a8200a64e60566c2fad327ef61fe157))
- add shared duplicate and runtime dependency gates ([#5](https://github.com/servrox/code-quality/issues/5)) ([a066c68](https://github.com/servrox/code-quality/commit/a066c68188d1a6adde07213d70be4e9a22378b4a))
- default duplicate checks to zero without a baseline ([61af699](https://github.com/servrox/code-quality/commit/61af69967c608f4af89c8a7c596cb3d217ea8e83))

### Bug Fixes

- reject symlink baseline updates ([#9](https://github.com/servrox/code-quality/issues/9)) ([01aada4](https://github.com/servrox/code-quality/commit/01aada47e1642cc6e2052fab2315d957f7243019))
- **release:** integrate quality gates at the published baseline ([5ca5136](https://github.com/servrox/code-quality/commit/5ca51367c61ee95812ed0f6c00568cc16a823258))
- **release:** validate the candidate's manifest history ([2c46fe6](https://github.com/servrox/code-quality/commit/2c46fe625a59c5f3979b8ea88e75b52553d80ac9))

## 0.1.0

- Shared Ultracite and Oxc linting and formatting presets for TypeScript projects, with optional React and Playwright lint configuration.
- Duplication and dependency rules, runtime-cycle detection, and diagnostics baseline helpers for incremental adoption.
- Public npm packaging with strict consumer type checks, GitHub Actions staging, and Apache-2.0 licensing.
- Updated ESLint and SonarJS to use a patched `minimatch` dependency.
