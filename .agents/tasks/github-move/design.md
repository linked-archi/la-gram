# GitHub history migration

The migration built both histories in mirror clones with `git filter-repo`. It normalized author
identities, replaced absolute checkout paths in files and messages, and remapped commit citations.
Publication carried branches and tags. The first release workflow ran through the pull request
that introduced it, after branch rules and release environments were configured.

The kernel inherited the history of the files it took from la-gram. The graft used the la-gram
commit now named `3ef817d`. Its filtered tree became kernel commit `111ce17`, the parent of the
kernel's first own commit, `3d7014e`. Preserving both histories keeps the changes made during the
extraction distinguishable from the app's original model code.
