# ADR 0003. Finalize the GitHub release after npm approval

Status: Accepted

Extends [ADR 0002](0002-automate-npm-release-staging.md).

## Context

An npm maintainer approves the staged archive with 2FA. GitHub needs an explicit handoff after that approval. npm documents CLI and browser approval, and no supported approval webhook was verified for this repository.

## Decision

The staging workflow records the verified version, commit and archive SHA-256, then assigns one GitHub issue per staged candidate to the release maintainer. The issue links to the existing release workflow. The maintainer dispatches that workflow with the expected version once npm shows it as Latest. Pushes to protected main also reconcile the current version.

The workflow may make a release GitHub Latest only when the public npm version and the associated trusted staging evidence agree. It uses a repository-scoped release App token with Contents and Workflows write for tag/release mutations, including when workflow files on `main` have changed since staging. Reads and issue/label updates use the GitHub Actions token. Release Please controls version calculation and the next release PR. The workflow rechecks the handoff issue after verifying publication and updating the merged PR label so a concurrent notification is also closed.

## Consequences

The release can be temporarily out of sync between npm approval and the next workflow trigger. The open issue makes the handoff visible. The process uses no scheduled registry requests or new npm credentials. The existing release App installation must approve Workflows write before rollout. Failed runs surface the reason in Actions and can retry from the same verified candidate. The manual recovery checklist also applies if staging succeeds but the receipt upload fails or the evidence expires. A completed manual recovery verifies candidate identity without requiring that failed job or missing receipt; new automated release writes still require successful staging and matching archive hashes.
