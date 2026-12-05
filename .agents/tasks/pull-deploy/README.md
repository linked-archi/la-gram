# Pull deployment

la-gram 0.4.0 moved web deployment to GitHub Releases. The app.linked.archi server fetches the
production and alpha channels independently. This keeps nginx in control of its response headers and
removes the need for a server credential in CI.

The release checksum checks the downloaded bytes. The build attestation also verifies the release
workflow, source ref and GitHub-hosted runner. The installer atomically switches the served symlink,
checks the site, and reinstates the preceding release if that check fails. It holds a rejected build
so the next timer run can wait for a new build, and keeps version pages independently of release
pruning. The alpha remains a rolling prerelease.

The migration tested an Ubuntu container configured like the server, including successful
installation, rejection of a modified artifact or a wrong source ref, rollback, and recovery after
a failed site check. The current repository tests the workflow and installer in
[`pull-deploy.test.ts`](../../../src/__tests__/pull-deploy.test.ts).

- [Release workflow and deploy contract](../../../RELEASING.md#installed-by-the-server)
- [Server configuration](../../../HOSTING.md#applinkedarchi)
- [Install, verify, roll back, or configure failure notifications](../../../ops/pull-deploy/README.md)

The original checklist is in Git history. Host-side changes and retirement of the old credentials
are tracked operationally with the legacy [GitHub move](../github-move/README.md).
