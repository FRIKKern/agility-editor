<h1 align="center"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/agility-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/brand/agility-light.svg">
  <img src="docs/brand/agility-light.svg" width="830" alt="Agility Editor, a Barkpark project"></picture></h1>

**Agility Editor lets authors build Barkpark pages that ship with their proof.** An independent Judge opens the saved page in Chrome, compares it with the canvas and records the results for that revision.

<p align="center"><a href="https://github.com/FRIKKern/agility-editor/blob/main/docs/roadmap.json"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/roadmap-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/brand/roadmap-light.svg">
  <img src="docs/brand/roadmap-light.svg" width="830" alt="Milestones and their proof counts. Maske jumps over the milestone in progress."></picture></a></p>

## Three things matter most

1. **Place each block once per layout.** [Move an image with the keyboard](https://github.com/FRIKKern/agility-editor/blob/main/src/element/keyboard.js) on the wide grid and keep its phone position pinned.
2. **Keep one source for the words.** [Bind a heading to a document field](https://github.com/FRIKKern/agility-editor/blob/main/scripts/dev-bound-parity.test.mjs) and use it on the web, in email and in the terminal.
3. **Catch a bad page before publishing.** [Eleven deliberate faults](https://github.com/FRIKKern/agility-editor/blob/main/judge/judge.test.mjs) test whether the Judge spots problems such as clipped text and low contrast.

<p align="center"><a href="https://github.com/FRIKKern/agility-editor/blob/main/docs/images/hero.svg"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/brand/hero-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/brand/hero-light.svg">
  <img src="docs/images/brand/hero-light.svg" width="830" alt="An image snaps to the grid. The Judge compares five widths and reports zero drift for this page."></picture></a></p>

*In this illustration, “Proof signed” means [one revision passed the Judge’s checks](https://github.com/FRIKKern/agility-editor/blob/main/docs/SEAMS.md#seam-3-the-proof-bundle). CI compares [all 393 sections](https://github.com/FRIKKern/agility-editor/blob/main/scripts/dev-m2-fluid.mjs) separately.*

## Run it

Use Node.js 22.12 or later. **Check page** also needs Chrome or Chromium.

```sh
npm ci
npm run dev
```

Open the address printed in the terminal. Write a title, press **Enter** and write a text. Choose **+ Block** to add an image under it. Select the image, press **Alt + →** to move it one column, then **Shift + →** to widen it. In an article, **Shift + ↓** selects the next block too, and **Alt + ↓** moves the selected blocks together past the block below. Choose **Check page** and open **Live page** to see the saved draft without the grid.

## Where we are

| What works | What the evidence covers |
| --- | --- |
| [Web canvas](https://github.com/FRIKKern/agility-editor/blob/main/src/element/bp-agility.js) | A new page is a title and a text. The page the tests measure has a heading, paragraph, image and button. The [live comparison](https://github.com/FRIKKern/agility-editor/blob/main/scripts/dev-m1-parity.test.mjs) allows up to 1 px of drift at widths of 320, 480, 768, 1280 and 1440 px. |
| [Email](https://github.com/FRIKKern/agility-editor/blob/main/src/ops/mail-render.js) and [Terminal](https://github.com/FRIKKern/agility-editor/blob/main/src/ops/tui-transform.js) | Preview the same blocks as email HTML or terminal cells. [Markdown, print, Word and EPUB](https://github.com/FRIKKern/agility-editor/blob/main/docs/decisions/0008-universal-block-and-graceful-surface-translation.md) are planned. |
| [Editing gestures](https://github.com/FRIKKern/agility-editor/blob/main/docs/roadmap.json) | CI replays [25 interactions](https://github.com/FRIKKern/agility-editor/blob/main/scripts/m2-traces.mjs). An independent verifier [signed off](https://github.com/FRIKKern/agility-editor/blob/main/docs/journeys-m2-4-evidence.md) all five [walkthroughs](https://github.com/FRIKKern/agility-editor/blob/main/docs/JOURNEYS.md). The owner [approved the behaviour](https://github.com/FRIKKern/agility-editor/blob/main/docs/m2-3-signoff-evidence.md) of multi-select, group moves and typing undo. Visual design remains unapproved. |

## How we build it

A [universal block](https://github.com/FRIKKern/agility-editor/blob/main/docs/decisions/0008-universal-block-and-graceful-surface-translation.md) carries content, meaning and field bindings. The section owns its position on each grid. The [embed contract](https://github.com/FRIKKern/agility-editor/blob/main/docs/SEAMS.md#accepting-edits-in-02) lets a host accept edits before the canvas applies them.

<p align="center"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/architecture-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/brand/architecture-light.svg">
  <img src="docs/brand/architecture-light.svg" width="830" alt="Planned architecture. Authors and agents edit a draft. The Judge checks that revision before Barkpark publishes it."></picture></p>

The diagram includes the planned Barkpark publishing path. The standalone editor checks a local draft and serves it at `/live`.

[Contributing](https://github.com/FRIKKern/agility-editor/blob/main/CONTRIBUTING.md) · [Security](https://github.com/FRIKKern/agility-editor/blob/main/SECURITY.md) · [Embed package](https://github.com/FRIKKern/agility-editor/blob/main/docs/EMBED-PACKAGE.md)

<p align="center"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/park-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/brand/park-light.svg">
  <img src="docs/brand/park-light.svg" width="830" alt="Maske in a garden of flowering cherries, with Mount Fuji beyond the lake."></picture></p>

[Barkpark](https://github.com/FRIKKern/barkpark) · [Agility Editor](https://github.com/FRIKKern/agility-editor) · [Portable Doc](https://github.com/FRIKKern/portable-doc) · [Barkpark Studio](https://github.com/FRIKKern/barkpark-studio) · [Fluid Editor](https://github.com/FRIKKern/fluid-editor) · [Barkever](https://github.com/FRIKKern/barkever) · [BarkBot](https://github.com/FRIKKern/barkbot) · [Barkdown](https://github.com/FRIKKern/barkdown) · [MinMacs](https://github.com/FRIKKern/minmacs) · [Barkpark Supervision](https://github.com/FRIKKern/barkpark-supervision)

[Apache 2.0](LICENSE) · [Attribution](NOTICE) · [Geist fonts](https://github.com/FRIKKern/agility-editor/blob/main/scripts/hero/Geist-OFL.txt) · Maske, the knitted letters and one rose stitch are Barkpark house art.
