# Installation

Install the package in the project you want to check. For work on this package itself, see [Contributing](../CONTRIBUTING.md#develop-and-verify).

## Install or repair

Inspect the project's existing lint and format configs, package scripts, and CI before changing them.

Use Node.js **24.15.0 or newer** and the repository's existing package manager. Resolve the current stable published release during setup, repair or an explicit update. The CLI can prepare common root scripts and matching tool dependencies.

```sh
npm view @servrox/code-quality@latest version engines peerDependencies dist.integrity deprecated --json
pnpm dlx @servrox/code-quality@latest setup
pnpm dlx @servrox/code-quality@latest setup --apply
pnpm install
```

Use the package runner for your repository, such as `npm exec --package=@servrox/code-quality@latest -- code-quality setup` or `yarn dlx -p @servrox/code-quality@latest code-quality setup`. Run the command from the repository root. Setup and repair preview changes by default. Apply after reviewing any occupied script names and incompatible tool declarations.

Setup and repair edit `package.json`. They update the previous standard `quality:fix` script from `code-quality fix` to `code-quality fix --scope all`. If setup reports an occupied script, review its manifest entry even if the referenced file was deleted. If a tool version conflicts, review the version required by the chosen release before changing the pin.

Setup prepares the manifest. Continue with [project configuration](configuration.md#configure-a-project), then run the [suite commands](commands.md#suite-commands). Commit the manifest, lockfile, and project configs together.

## Version and lockfile policy

For the default npm policy, keep `"@servrox/code-quality": "latest"` in root devDependencies and commit the concrete resolution in the existing lockfile. Preserve an accepted repository-specific source or version policy. At update time refresh the package's lockfile resolution with your package manager and verify the selected version against the approved release. Some release-age policies resolve an older version. Report the blocked version and keep the qualified lockfile when that happens. Use frozen installs for CI and normal verification. The runner uses the installed tools and does not consult the registry.

The version selected for the setup CLI and the version installed into the project are separate decisions. An exact CLI version does not pin the manifest entry that setup writes.

Current CLI behavior:

- `setup` and `repair` propose `latest` for the provider dependency, including when a version pin or Git source already exists; `--apply` writes that change.
- `doctor` reports any provider declaration other than literal `latest` in root devDependencies as a blocking manifest issue.
- An accepted non-default policy therefore needs a reviewed manual integration. Preserve the approved declaration, qualify the installed release or revision, wire the shared configs and checks, and report the doctor policy mismatch explicitly. Do not apply a conflicting setup change or describe this integration as passing doctor.

### Reviewed source fallback

If the required public npm release is unavailable, use a reviewed full Git SHA only when the repository's accepted source policy permits that fallback. Record the selected revision and why the published release could not be used. Do not silently substitute an unreviewed branch or an older release. Return to the stable npm release when the repository's policy allows it.

## Troubleshooting

### Multiple package binaries

If `pnpm dlx` reports multiple binaries, check which release it resolved. Releases before 0.3.0 did not include the setup command. Use `pnpm dlx --package=@servrox/code-quality@0.3.0 code-quality setup` to select the release and executable explicitly.

The version in this example is a historical compatibility workaround, not a recommendation to downgrade. Resolve and verify the current stable release before normal setup or updates.

### Release-age policies

The exact version in that command selects the setup CLI. The subsequent install still resolves the `latest` entry in the manifest. If the release-age policy selects an older version, wait for the intended release to become eligible or, if your policy allows it, use a package-specific exception for that install:

```sh
pnpm --config.minimum-release-age-exclude=@servrox/code-quality install
pnpm list @servrox/code-quality --depth 0
```

### Occupied scripts or incompatible tools

Review the manifest entry for an occupied script even if its referenced file no longer exists. Review the chosen release's tool requirements before changing an existing version pin, then preview setup or repair again.

The package keeps the consumer's TypeScript compiler and framework choices. See [TypeScript coverage and tool compatibility](configuration.md#type-aware-linting-and-typescript-coverage).
