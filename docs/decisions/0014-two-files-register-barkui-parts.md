# 0014 Two files may name UI SDK, to register BarkUI's parts

Status: accepted, 2026-12-22. An exception to [0002](0002-barkui-consumption.md), which stands for everything else.

**Decision.** `scripts/lib/sdk-parts.mjs` and `scripts/lib/sdk-parts.css` may import UI SDK. They are
`@agility/editor/parts` and `@agility/editor/parts.css`, for a host with a bundler. They name only what BarkUI names
for the parts the editor uses, in the same order.

**Why.** BarkUI has the look of its parts, and each part's `part.json` names the module that registers it, but BarkUI
has no file that does it. A server can read those lists when it starts. A bundler needs the names in a file. Without
one, the editor builds in such a host without a warning and has no parts and no colours.

**Held by.** The `no-ui-sdk` check: the two files by name, and no other. `test/sdk-parts.test.mjs`: the parts are
those in BarkUI's lists and the styles are those `editorAssets()` links, none more and none less. Any other line in the
two files is refused.

**It ends** when BarkUI has a file of its own that registers its parts. Then the two files import that, and the two
names go out of the check.
