<h1 align="center">@servrox/code-quality</h1>

<p align="center"><img src="./docs/assets/code-quality-banner.svg" alt="Code with diagnostic markers and a dependency graph" width="420" /></p>

<p align="center">
  <strong>One quality gate for linting, formatting, dead code, duplicates and architecture.</strong><br />
  Shared presets for JavaScript and TypeScript projects.<br />
  Your repository owns its framework rules and source paths.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@servrox/code-quality"><img src="https://img.shields.io/npm/v/%40servrox%2Fcode-quality" alt="npm version" /></a>
  <a href="https://github.com/servrox/code-quality/actions/workflows/ci.yml"><img src="https://github.com/servrox/code-quality/actions/workflows/ci.yml/badge.svg?branch=main" alt="Package checks" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="Apache-2.0 license" /></a>
</p>

<p align="center">
  <a href="https://www.ultracite.ai/" title="Ultracite"><picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/logos/ultracite-dark.svg" /><img src="./docs/assets/logos/ultracite-light.svg" alt="Ultracite" height="32" /></picture></a>
  &emsp;
  <a href="https://knip.dev/" title="Knip"><img src="./docs/assets/logos/knip.svg" alt="Knip" height="32" /></a>
  &emsp;
  <a href="https://github.com/kucherenko/jscpd" title="jscpd"><img src="./docs/assets/logos/jscpd.svg" alt="jscpd" height="32" /></a>
  &emsp;
  <a href="https://github.com/sverweij/dependency-cruiser" title="Dependency Cruiser"><picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/logos/dependency-cruiser.png" /><img src="./docs/assets/logos/dependency-cruiser.svg" alt="Dependency Cruiser" height="32" /></picture></a>
  &emsp;
  <a href="https://www.typescriptlang.org/" title="TypeScript"><img src="./docs/assets/logos/typescript.svg" alt="TypeScript" height="32" /></a>
  &emsp;
  <a href="https://nodejs.org/" title="Node.js®"><img src="./docs/assets/logos/nodejs.svg" alt="Node.js®" height="32" /></a>
</p>

<p align="center">
  <a href="#quick-start">Installation</a> ·
  <a href="#agent-prompts">Agent prompts</a> ·
  <a href="#daily-commands">Commands</a> ·
  <a href="#documentation">Documentation</a>
</p>

## Quick start

**Requires Node.js ≥24.15.0.** Work from the repository root with its existing package manager.

### With a coding agent

<a href="https://github.com/stark-ai-de/agent-skills">
  <picture>
    <source media="(max-width: 640px)" srcset="./docs/assets/agent-skills-banner-compact.svg" />
    <img src="./docs/assets/agent-skills-banner.svg" alt="Set up with your coding agent — open the Agent Skills repository" />
  </picture>
</a>

Install the [Code Quality skill](https://github.com/stark-ai-de/agent-skills/tree/main/skills/engineering-workflows/code-quality), then use the [setup prompt](#set-up-a-project):

```sh
npx skills@latest add stark-ai-de/agent-skills --skill code-quality
```

### With the CLI

For the default npm policy, inspect the release and preview the manifest changes; review the preview before applying:

```sh
npm view @servrox/code-quality@latest version engines peerDependencies dist.integrity deprecated --json
pnpm dlx @servrox/code-quality@latest setup
pnpm dlx @servrox/code-quality@latest setup --apply
pnpm install
```

Setup edits `package.json`. Complete the integration:

1. **Configure:** [import the shared presets](docs/configuration.md#configure-a-project), set maintained roots and tool entrypoints.
2. **Verify:** run `pnpm run quality:doctor`, `pnpm run quality:check` and a representative rejecting case.
3. **Enforce:** run the full check in required CI after a frozen install.

Setup writes `latest` to the manifest; commit the resolved lockfile. Accepted version pins or Git sources need [manual qualification](docs/installation.md#version-and-lockfile-policy), since setup and doctor enforce the default policy.

<details>
<summary>npm / Yarn alternatives and setup troubleshooting</summary>

- npm: `npm exec --package=@servrox/code-quality@latest -- code-quality setup`
- Yarn: `yarn dlx -p @servrox/code-quality@latest code-quality setup`
- Append `--apply` after reviewing the preview, then install with that package manager.
- [Multiple binaries, release-age policies and conflicting scripts](docs/installation.md#troubleshooting).

</details>

## What's included

| Check | Tool | Finds or enforces |
| --- | --- | --- |
| Lint | [Oxlint](https://oxc.rs/docs/guide/usage/linter) + [Ultracite](https://www.ultracite.ai/) | Shared rules, complexity limits and module interfaces |
| Format | [Oxfmt](https://oxc.rs/docs/guide/usage/formatter) + Ultracite | Formatting and import order |
| Dead code | [Knip](https://knip.dev/) | Unused files, exports and dependencies |
| Duplicates | [jscpd](https://github.com/kucherenko/jscpd) | Repeated code |
| Architecture | [Dependency Cruiser](https://github.com/sverweij/dependency-cruiser) | Runtime cycles and configured module boundaries |

## Agent prompts

Copy a prompt into your coding agent after installing the skill. The [skill workflows](https://github.com/stark-ai-de/agent-skills/blob/main/skills/engineering-workflows/code-quality/SKILL.md) contain the detailed procedure.

### Set up a project

```text
Use the code-quality skill to set up @servrox/code-quality in this repository.
Preserve the package manager, TypeScript version, required checks and version policy.
Wire presets and CI; verify a rejecting case. Report version, checks and blockers.
Use a baseline only when an approved migration decision covers it.
```

### Inspect without changes

```text
Use the code-quality skill's doctor workflow to inspect this repository.
Do not change files or dependencies. Report missing checks, unverified preset
coverage, configuration problems and CI gaps, ordered by impact.
```

### Fix this task's files

```text
Run the full quality:check using the existing Code Quality integration.
Apply supported lint and format fixes only to files changed in this task.
Run the full quality:check again and report remaining findings.
Keep dependencies and baseline policy unchanged.
```

### Update an existing integration

```text
Use the code-quality skill's update workflow to update @servrox/code-quality.
Follow this repository's accepted version and lockfile policy.
Preserve the package manager, TypeScript version and required checks.
Reconcile configs and CI. Run the full quality:check.
Report the resolved version, results and remaining blockers.
```

## Daily commands

| Command | Purpose |
| --- | --- |
| `pnpm run quality:check` | Full gate: all five tools and required repository extensions |
| `pnpm run quality:check:changed` | Lint and format Git-selected files |
| `pnpm run quality:fix` | Apply supported lint and format fixes to maintained files |
| `pnpm run quality:report --json` | Findings and coverage as JSON |
| `pnpm run quality:doctor` | Inspect scripts, tool versions, configuration and source coverage |

- Focused fix: `pnpm run quality:fix -- src/orders/`.
- Named scopes and file selections cover **lint and formatting only**; run the full `quality:check` before and after.
- Keep compiler, framework and test checks as required extensions. [Scopes, Git selection and CI →](docs/commands.md)

<details>
<summary>Example: a configured integration's doctor output</summary>

```text
lint: configured
format: configured
deadcode: configured
duplicates: configured
architecture: configured
```

Captured from a configured fixture. Doctor confirms wiring and coverage, not that every intended rule is active; verify a rejecting case and run the full gate.

</details>

## Documentation

| Guide | Contents |
| --- | --- |
| [Installation](docs/installation.md) | Release qualification, lockfiles, repair and troubleshooting |
| [Configuration](docs/configuration.md) | Native presets, full suite, multiple lint passes and monorepos |
| [Commands](docs/commands.md) | Scopes, fixes, Git-selected files, reports and CI |
| [Presets and API](docs/reference.md) | Exports, limits, counting and runtime configuration |
| [Baselines](docs/baselines.md) | Approved migration debt, pruning and regression behavior |
| [Architecture](docs/architecture-guardrails.md) · [Deep modules](docs/deep-modules.md) | Interfaces, boundaries and intentional exceptions |
| [Duplicate scanning](docs/duplicate-scanning.md) | Coverage, exclusions and standalone CLI |

[Contributing and verification](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [Apache-2.0](LICENSE) · [Logo sources](docs/assets/README.md)
