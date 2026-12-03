# Reconcile npm and GitHub releases

## Goal

After a maintainer approves a staged npm package, make the matching GitHub release Latest at the verified commit. Provide a visible, assigned handoff from successful staging through verified publication.

## Release flow

1. Release Please proposes a version and changelog. Package checks and protected main gate the merge. The existing stage-only npm Trusted Publisher submits the checked archive for interactive 2FA approval.
2. Successful staging uploads a receipt with version, commit and SHA-256. GitHub Actions assigns one issue per version and commit to the release maintainer. The issue records the stage ID, staging run and link to **Prepare release PR**.
3. After approval, the maintainer selects **Run workflow** on main and enters the expected version. Any push to main also checks the current manifest. The registry must report the candidate as npm Latest before GitHub publication.
4. Use npm provenance to locate the protected-main staging attempt. Verify the associated Release Please PR, require a successful staging job and compare the published archive with the staged receipt before new release writes. Publish from that commit's changelog and designate the release Latest using the release App token. Verify the tag and release, update the PR label, re-read and close the handoff issue and resume Release Please.
5. On a retry, finish any incomplete steps for the same tag. A fully completed manual recovery can resume Release Please after candidate identity checks even if the original receipt upload failed. Stop on mismatching evidence, a conflicting tag or a newer GitHub Latest. Keep the issue open while approval is pending or verification fails.

[ADR 0003](../adrs/0003-finalize-github-release-after-npm-approval.md) augments the staging contract in ADR 0002. GitHub Actions owns future automated release writes. The one-time v0.6.0 recovery is performed with the maintainer account.

## Acceptance and rollout

- The npm archive for v0.6.0 matches staging run 47148503670 and GitHub points to release-PR commit `9b2310f1b900f73f78ea74ec9e03cf93ac00c1a8`. GitHub and npm report the same Latest and PR #26 is tagged.
- Before rollout, grant and approve Workflows write for the existing release App installation. Its release writer token is scoped to this repository and Contents/Workflows write; reads and handoff updates retain the Actions token.
- Run `pnpm verify` and `node --test tests/release/*.test.mjs`. Exercise pending approval, successful reconciliation, a wrong expected version, mismatched archive or tag, a newer GitHub release, concurrent handoff creation, tag API errors, token routing and manual recovery after a failed receipt upload.
- At the next real release, verify one assigned issue after staging, no GitHub release before the public npm version matches, and a verified release with the issue closed after workflow dispatch. Follow the [manual recovery checklist](../../CONTRIBUTING.md#release-checklist) if the staging receipt is unavailable.
