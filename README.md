<h1 align="center"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/agility-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/brand/agility-light.svg">
  <img src="docs/brand/agility-light.svg" width="830" alt="Agility Editor, a Barkpark project"></picture></h1>

**Agility Editor lets authors build Barkpark pages that ship with their proof.** An independent Judge opens the saved page in Chrome, compares it with the canvas and records the results for that revision.

<p align="center"><a href="docs/roadmap.json"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/roadmap-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/brand/roadmap-light.svg">
  <img src="docs/brand/roadmap-light.svg" width="830" alt="Milestones and their proof counts. Maske jumps over the milestone in progress."></picture></a></p>

## Three things matter most

1. **Place each block once per layout.** [Move an image with the keyboard](src/element/keyboard.js) on the wide grid and keep its phone position pinned.
2. **Keep one source for the words.** [Bind a heading to a document field](scripts/dev-bound-parity.test.mjs) and use it on the web, in email and in the terminal.
3. **Catch a bad page before publishing.** [Ten deliberate faults](judge/judge.test.mjs) test whether the Judge spots problems such as clipped text and low contrast.

<p align="center"><a href="docs/images/hero.svg"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/brand/hero-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/brand/hero-light.svg">
  <img src="docs/images/brand/hero-light.svg" width="830" alt="An image snaps to the grid. The Judge compares five widths and reports zero drift for this page."></picture></a></p>

*In this illustration, “Proof signed” means [one revision passed the Judge’s checks](docs/SEAMS.md#seam-3-the-proof-bundle). CI compares [all 393 sections](scripts/dev-m2-fluid.mjs) separately.*

## Run it

Use Node.js 22 or later. **Check page** also needs Chrome or Chromium.

```sh
npm ci
npm run dev
```

On this review branch the printed address opens **Willow** on the Vikja draft. Click a heading and type, or press Enter to write at the end. Click a selected paragraph again to place the caret. Choose **Done** or click outside to save. The native box shows the current paragraph as plain text while you type. Its emphasis and links return when you finish.

1. Hover between the linen and breakfast paragraphs, or select the passage to reveal the scissors. Cut before **Breakfast**.
2. Drag the new passage toward the right edge of the rooms passage. Drop on **Two columns**. Change *eight* to *nine* and choose **Done**.
3. Drag Breakfast toward the bottom of the rooms passage. Aim at **Join after** to preview the order. Only release on **Release to join** to combine them. Escape cancels.
4. Write more. Undo twice to recover the edited pair. Reload this tab or narrow the window to check the reading order. The dev server holds the draft until it stops. Undo history belongs to this tab.

For the original workspace, including **Check page**, **Live page** and the inspector, run `npm run dev:classic`. Willow and the Join proposal are for review only. No design approval or production rollout is implied.

Run `node --test scripts/willow-captures.mjs` for the Chrome workflow. Run `node --test scripts/m2-captures.mjs` on the original workspace and `AGILITY_WILLOW=1 node --test scripts/m2-captures.mjs` for the same gestures on Willow. Set `AGILITY_EVIDENCE_DIR` outside the checkout to save screenshots.

## Where we are

| What works | What the evidence covers |
| --- | --- |
| [Web canvas](src/element/bp-agility.js) | The starter page has a heading, paragraph, image and button. The [live comparison](scripts/dev-m1-parity.test.mjs) allows up to 1 px of drift at widths of 320, 480, 768, 1280 and 1440 px. |
| [Email](src/ops/mail-render.js) and [Terminal](src/ops/tui-transform.js) | Preview the same blocks as email HTML or terminal cells. [Markdown, print, Word and EPUB](docs/decisions/0008-universal-block-and-graceful-surface-translation.md) are planned. |
| [Editing gestures](docs/roadmap.json) | CI replays [25 interactions](scripts/m2-traces.mjs). An independent verifier [signed off](docs/journeys-m2-4-evidence.md) all five [walkthroughs](docs/JOURNEYS.md). The owner [approved the behaviour](docs/m2-3-signoff-evidence.md) of multi-select, group moves and typing undo. Visual design remains unapproved. |

## How we build it

A [universal block](docs/decisions/0008-universal-block-and-graceful-surface-translation.md) carries content, meaning and field bindings. The section owns its position on each grid. The [embed contract](docs/SEAMS.md#accepting-edits-in-02) lets a host accept edits before the canvas applies them.

<p align="center"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/architecture-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/brand/architecture-light.svg">
  <img src="docs/brand/architecture-light.svg" width="830" alt="Planned architecture. Authors and agents edit a draft. The Judge checks that revision before Barkpark publishes it."></picture></p>

The diagram includes the planned Barkpark publishing path. The standalone editor checks a local draft and serves it at `/live`.

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Embed package](docs/EMBED-PACKAGE.md)

<p align="center"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/park-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/brand/park-light.svg">
  <img src="docs/brand/park-light.svg" width="830" alt="Maske in a garden of flowering cherries, with Mount Fuji beyond the lake."></picture></p>

[Barkpark](https://github.com/FRIKKern/barkpark) · [Agility Editor](https://github.com/FRIKKern/agility-editor) · [Portable Doc](https://github.com/FRIKKern/portable-doc) · [Barkpark Studio](https://github.com/FRIKKern/barkpark-studio) · [Fluid Editor](https://github.com/FRIKKern/fluid-editor) · [Barkever](https://github.com/FRIKKern/barkever) · [BarkBot](https://github.com/FRIKKern/barkbot) · [Barkdown](https://github.com/FRIKKern/barkdown) · [MinMacs](https://github.com/FRIKKern/minmacs) · [Barkpark Supervision](https://github.com/FRIKKern/barkpark-supervision)

[Apache 2.0](LICENSE) · [Attribution](NOTICE) · [Geist fonts](scripts/hero/Geist-OFL.txt) · Maske, the knitted letters and one rose stitch are Barkpark house art.
