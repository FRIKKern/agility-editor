# Agility

**#146–#207 HOLD.** Agents propose. Never push to main, merge your own PR, sign journeys, publish or open other irreversible gates.
Read the [task map](docs/TASKS.md) for layers, Web ↔ Email ↔ TUI, seams, proof, ports or security.

1. One behaviour per PR. Before pushing, pass `node scripts/check.mjs`, `npm run typecheck` and the tests for the
   files you changed, one file at a time. Hosted CI runs the full `node --test`; don't run it on a shared machine.
   Many tests start Chrome through a helper, so check first. CI proof is `gate`.
2. Every check must fail on `scripts/checks/<name>/plant/` to merge.
3. Empty input fails unless `emptyOk` explains why.
4. No third-party material. Cite Fluid Editor’s oracle by id only (`FE:T0009`). Never copy recorded ids, markup, CSS, traces or findings.
5. Start ports with `// Ported from fluid-editor@<sha> <path>` from `fe/index.json`. Never edit NOTICE.
6. Pin exact versions or hashed tarballs.
7. Separate PRs for `src/` and `judge/` (`pr-scope`).
8. Never commit results. CI recounts. Browser results belong in proof bundles.
9. Lead only — laws, known misses, coverage rows, ratchet ceilings and decisions.
10. No personal names, emails, hosts, machine names, local paths or costs in public text.
11. A new test must turn red on a fault an author or a reader would meet, and you have seen it do so. Lost text, wrong
    access and leaks count, even when nobody sees them on screen. Use a browser only for layout, focus or input. Before
    you take a case away, plant the faults it guards: the tests that stay must catch every one.
