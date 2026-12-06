<h1><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/agility-dark.svg"><img src="docs/brand/agility-light.svg" width="772" alt="Agility Editor"></picture></h1>
<p><sub>a <a href="https://github.com/FRIKKern/barkpark">Barkpark</a> project</sub></p>
<p><img src="docs/brand/roadmap.svg" width="768" alt="Agility roadmap: milestones M0 to M6, how many of each one's criteria are met, and the galloping dog at the milestone now moving. Drawn from docs/roadmap.json."></p>

**A page editor whose pages ship with their proof. Other page builders publish whatever the canvas shows you; Agility will not publish a page until a judge that did not build it has shown the page holds at every width, on every surface, under hostile content.**

Agility is the page and website editor for [Barkpark](https://github.com/FRIKKern/barkpark), the open-source CMS you run yourself: one typed block contract and a tactile canvas for it. A block carries its content and its meaning, the section around it owns where it sits, and nothing reaches readers until the proof is clean. Three things matter most:

1. **[Proof before publish](#why-agility).** Every rule is a law with a check and a *planted defect*, and a check that cannot fail on its plant does not merge. The first judge must catch all 10 of its seeded faults before it guards a real page.
2. **[One block, every surface](#why-agility).** A block lowers to a kernel of 12 element types that a page, a Paper and, later, an email, print and the terminal can all draw; a signed *loss ledger* says what a surface loses.
3. **[Feel you can measure](#why-agility).** Drag, keys and undo are graded against recorded gestures. Fluid Editor, whose proven code Agility reuses, passes 1 of the 5 feel laws we measured: it is the floor, not the bar.

> [!NOTE]
> **The editor does not run yet.** The repository is new: what exists is the plan, the first checks with CI on every pull request, and three numbers measured in week one (M0). "Agility" is a working name, and a trademark check comes before any release. Licensed under [Apache-2.0](LICENSE).

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/deriver-kill-test-dark.svg"><img src="docs/brand/deriver-kill-test-light.svg" width="768" alt="Can the phone layout be derived from the wide one? Box agreement with the human phone layout on the held-out half of 370 Fluid Engine sections: B0, the plain stack baseline, 59.9 percent; D2, the tuned deriver, 56.7; D1, designed first, 53.5; D3, 51.5. Every deriver lost to the baseline. All four sit in the 50 to 80 percent band, where derived frames are only a suggestion."></picture>

<sub><b>Our first kill-test, and we lost it.</b> Before writing editor code we asked whether a phone layout can be derived from the desktop one.</sub><br><sub><b>How we measured.</b> Four derivers against the phone layouts people made by hand in 370 Fluid Engine sections (1,477 blocks, 56 sites). A block agrees when both column edges are within one column of the human box and it keeps its place in reading order. The metric was written before the run; the test half was read once and never tuned on.</sub><br>
<sub><b>Predicted, then measured.</b> We predicted about 55% for the designed deriver and 45% for the baseline. The plain stack won, 59.9% against 56.7% for our tuned deriver, which had won on the tuning half: overfitting. Part of "human" is Squarespace's own untouched stack, so true agreement is likely lower.</sub><br><sub><b>The decision.</b> Pins stay the truth; a derived phone frame is only a suggestion, and a future deriver must beat the stack on this half first.</sub><br><sub>Measured 6 December 2026 on fluid-editor <code>7cc8811</code> and checked by a separate reviewer. The measurement scripts move into <code>judge/</code>, and the scoreboard becomes generated, in the next pull requests.</sub>

**Contents:** [Why Agility](#why-agility) · [Status](#what-works-today-and-what-does-not-yet) · [Budgets](#budgets) · [Alternatives](#agility-and-the-alternatives) · [How it works](#how-it-works) · [Working on Agility, licence and art](#working-on-agility)

## Why Agility
Fluid Engine feels good under the hand, but its rows have fixed heights, so a longer heading or a translation can clip or overlap. Structured content tools keep content portable but leave layout to each front end. None of them proves a page before it goes live.

- **A judge that did not build the page** renders it in a real browser with real input and returns a *proof bundle* for one exact revision, after stressing it: 40% longer text, a heading three times as long, right-to-left, 200% zoom, a missing image. A fail-closed wall in Barkpark's core refuses to publish without it: a wall, not a plugin hook, because Barkpark's hooks can be dropped and swallow errors.
- **Agents propose, people publish.** A drag, a keystroke and an AI proposal are the same typed ops on a draft, graded by the same judge. A fault is ink and pattern with a plain sentence, and only a named person can accept it.
- **Four planes, four owners.** Content and meaning travel with the block; where it sits stays with its section, per frame; appearance is token names, resolved again wherever it lands.
- **Proven code, reused.** Agility ports Fluid Editor's solved parts and its method under the same licence. Fluid Editor's recordings of Squarespace and other third-party captures are cited by id, never copied.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/universal-block-dark.svg"><img src="docs/brand/universal-block-light.svg" width="768" alt="The universal block. A section owns arrangement, per frame, and it never travels. The block holds content and meaning, which travel, and appearance as token names. Lifted out, it lands in a page, a Paper, an email, print and the terminal. A loss ledger, signed by someone other than its author, says what a surface loses."></picture>

## What works today, and what does not yet
| Part | Status |
|---|---|
| The plan, the four seams (layout, ops, proof bundle, embed contract) | **Written**; seams [drafted](docs/SEAMS.md), not yet signed |
| M0 numbers: deriver 59.9% vs 56.7%; Fluid Editor 1 of 5 feel laws; 2,045 of 3,408 colour pairs below AAA | **Measured**, each checked by a separate reviewer |
| Checks with planted defects, CI on every pull request; the laws, the judge and its 10 seeded faults | **Partly**: the check runner and CI run today; the laws and the judge are the next pull requests |
| The canvas, `<bp-agility>` | **Not yet**: milestone M1, Barkpark's own home page edited and published through the wall |
| **Out by design** | No pixel positions inside a block · no silent layout inference · no agent publishing · no red for faults, only ink and pattern · no build step |

## Budgets
| Budget | Target | Checked today |
|---|---|---|
| Undo | one step per gesture | Not yet. Fluid Editor: 23 of 23 recorded gestures |
| Drag and typing latency, 4x CPU | frames missed per gesture, set with its plant | Not yet. Fluid Editor: p95 1.43 and 1.84 frames |
| Text contrast in chrome and default skins | 7:1 (AAA); non-text 3:1 | Not yet. BarkUI's current themes: 2,045 of 3,408 pairs fail |
| Checks on a pull request | fast checks under 60 s, no browser; the judge under 5 min on 4 shards | Partly: CI runs the fast checks on every pull request; no judge yet |
| Publish proof | under 60 s per page, cached per section | Not yet; a planned early kill-test will time it |
| Published page | zero script by default; layout shift ≤ 0.02 | Not yet |

## Agility and the alternatives
| | **Agility** (planned) | **Squarespace Fluid Engine** | **Sanity + Portable Text** |
|---|---|---|---|
| **Layout** | Grid per frame; rows grow with content | Grid with fixed rows; content can clip or overlap | Left to your front end |
| **Phone layout** | Pinned; a derived suggestion you accept | A separate phone grid, by hand or a stack | Left to your front end |
| **Portable content** | One contract, 12 kernel types, a loss ledger | Tied to Squarespace pages | Portable Text, the strongest today |
| **Checked before publish** | A separate judge and a fail-closed wall | No layout proof | Validation rules on fields and documents |
| **Where it runs** | Your Barkpark server | Squarespace's platform | Sanity's hosted Content Lake |

**Honest trade-offs.** Squarespace and Sanity are mature and widely used; Agility has no editor yet, and every "planned" cell is a promise. Our first measured bet went against us. Proof costs time on publish, so it has its own budget above. You run Barkpark yourself, so updates and backups are yours.

## How it works
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/architecture-dark.svg"><img src="docs/brand/architecture-light.svg" width="768" alt="Architecture. Authors use the bp-agility canvas; agents send typed ops only. Both send the same Patch ops to a Barkpark draft. On save or publish request the judge, a separate service with a headless browser, returns a proof bundle. The publish wall in Barkpark's core is fail-closed and needs proof for that exact revision. The compiler turns the published page into per-section CSS for web, email, print, the terminal and text."></picture>

The canvas and ops live in `src/`, the judge in `judge/`, the laws in `feel/`; drafts, the publish wall and the compiler are Barkpark's. The folders arrive pull request by pull request:
```
src/      the editor, no build; imports only go leftwards:
          model ← ops ← history ← geometry ← core ← canvas ← chrome ← element
feel/     the laws, one planted defect each; signed captures; corrections
judge/    the separate grader: real-input replay, box diff, 10 seeded faults
fe/       Fluid Editor ids at a pinned commit, so laws cite their source
scripts/  check.mjs: every check in parallel, one file each, each with a plant
docs/     journeys, seams, decisions; laws, checks and scoreboard generated
```

## Working on Agility
People and coding agents work the same way: a reviewed pull request with its proof attached, reviewed by someone who did not write it. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and report security problems as [SECURITY.md](SECURITY.md) says. There is no quick start yet, because nothing runs; when the canvas does, this section gets an agent prompt and manual steps.

**Licence and art.** [Apache-2.0](LICENSE); see [NOTICE](NOTICE). Code ported from [Fluid Editor](https://github.com/FRIKKern/fluid-editor) comes under the same licence; its third-party captures are excluded. The mark is Barkpark's house art: Maske the dog from [`docs/readme/banner-paper.svg`](https://github.com/FRIKKern/barkpark/blob/main/docs/readme/banner-paper.svg), redrawn clearing an agility hurdle, and the name in BARKPARK's knitted letters (B, A, R, K and P cut unchanged, the rest drawn on the same grid); the one rose stitch is the tongue.
