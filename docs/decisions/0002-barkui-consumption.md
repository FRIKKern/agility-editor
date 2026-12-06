# 0002 BarkUI is consumed as a published package

Status: accepted, 2026-12-06.

**Decision.** Editor chrome uses BarkUI's parts and tokens only, imported as `@barkpark/barkui`. Until that package
is published, a pinned, hashed release tarball built from Barkpark is used. No direct UI SDK import (`no-ui-sdk`),
no colour values in `src/` (`no-colour`).

**Why.** A git dependency cannot work: BarkUI is a folder inside the Barkpark monorepo and its token sheet lives
outside that folder. One look across apps needs one source.
