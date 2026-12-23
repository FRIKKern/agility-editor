# 0011 Main leans on the green run that tested the same files

Status: accepted, 2026-12-23. Adds to 0004.

**Decision.** After a merge, `main` runs only `plan` and `gate` when the pull request's newest run passed every job in
the list, `gate` too, on exactly the files `main` now has. `gate` then names that run. In every other case `main` runs
everything: other files, another pull request's run, a push that is not one merged pull request, a run that is red,
cancelled, over a day old or short of a job, a change to how CI runs, or no sure answer from GitHub
([ci-lean](../../scripts/ci-lean.mjs)).

**Why.** The same files were tested twice, and the second time held up the next pull request. A run tests the pull
request merged onto `main` as `main` stood then, a commit GitHub makes. That commit's files are compared, not the pull
request's last commit, which can have others.
