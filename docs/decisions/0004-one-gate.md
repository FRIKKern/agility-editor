# 0004 One required check: gate

Status: accepted, 2026-12-06.

**Decision.** CI ends in one aggregate job, `gate`, which needs every other job and fails unless each one passed
(the judge may be skipped only when the plan said it was not needed). A repository ruleset requires `gate` and a
pull request, and blocks force pushes. Only GitHub-hosted runners are used.

**Why.** One name to require means adding or splitting a check never changes the protection, and nothing merges
on a partial run.
