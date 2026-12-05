# Move to GitHub

la-gram and its kernel moved to the public `linked-archi` repositories on GitHub in November 2026.
la-gram 0.4.0 was the first release after the move. The repository has one release workflow, and
the deployment server pulls from GitHub Releases. The shared kernel is published on npm as
`@linked.archi/kernel`.

- [History and the kernel graft](design.md)
- [Release and publication procedures](../../../RELEASING.md)
- [Deployment on app.linked.archi](../pull-deploy/README.md)
- [Kernel package integration](../kernel-migration/README.md)

The original checklist called for archiving the former la-gram GitLab project, making it private
after the deployment switched, and retiring the former deploy credentials. This repository does
not record confirmation of those administrative steps. Desktop builds through 0.3.0 still contain
their original GitLab links.

The migration script, cited-hash inventory and original checklist are in Git history.
