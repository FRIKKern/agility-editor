<h1><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/agility-dark.svg"><img src="docs/brand/agility-light.svg" width="768" alt="Agility Editor, a Barkpark project"></picture></h1>

<p><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/roadmap-dark.svg"><img src="docs/brand/roadmap-light.svg" width="768" alt="Agility Editor milestones. Maske sprints and jumps in 17 frames, with a still pose for reduced motion."></picture></p>

**True 1:1 visual editing for Barkpark — built as web, adapted with taste for email, terminal, Markdown, print, Word, and EPUB.**

Design on a real visual canvas — like Wix Studio / Editor X — where every element connects straight to your document. Drop a heading and bind it to `doc.title`, or add a new field to the document type right from the canvas. Shape the same engine slightly differently and it becomes an email composer, a terminal editor, or something like Word.

1. **True 1:1 editing tied to real document fields.** Connect canvas elements directly to fields — or create new fields on the fly — and prove the rendered page matches the canvas before publishing.
2. **Built as web, translated with taste.** Start from a safe automatic fallback that always reads cleanly, then inspect side-by-side and adapt each format so it stays 1:1 in spirit — dropping or reimagining anything that would look ridiculous in that medium.
3. **Focused outputs, no format bloat.** **Web, Email, and Terminal** first — then **Markdown** (native `.md` with selective SVGs, never a whole file turned into an SVG), **PDF / Print, Word, and EPUB**.

> [!NOTE]
> **Honest status:** The `<bp-agility>` canvas, BarkUI controls, 12 feel laws, headless Chrome judge, and email/terminal converters are tested code on `main`. **`npm run dev` opens a standalone page you can click around:** its starting draft (heading, paragraph, figure and action) is editable on the canvas and in the inspector, wide and compact layouts are pinned and edited one at a time, and `/live` shows the saved draft. That is the first of `M1: One real page`'s five criteria; the other four (all-BarkUI chrome, the feel laws green on that page, the judge's ten seeded faults, live within 1px of the canvas) are still in progress.

## Built as web, adapted with taste

Everything is authored once as web. Content, meaning, and field bindings live on the block; layout lives on the section per screen size. From there, every other format follows two simple rules:

- **Guardrails first (always a safe fallback).** Automatic conversion always produces a clean, readable layout with your reading order, visual hierarchy, and field bindings intact — so nothing breaks and you can always revert to it.
- **Translate with taste (not blind conversion).** Humans and agents don't just trust the converter. They render the output beside the web original, inspect it visually, and refine it to fit its medium naturally — keeping the author's intention (1:1 in spirit), and leaving out or reinterpreting flourishes that don't make sense there (like crisp terminal art in TUI, or selective SVGs inside clean Markdown).
- **Focused list of formats:**

| Focus | Outputs | Notes |
| :--- | :--- | :--- |
| **Now** | **Web · Email · Terminal** | Canonical 1:1 web canvas, client-safe email HTML & inbox previews, and keyboard-driven terminal layouts. |
| **Next** | **Markdown (+SVG) · PDF / Print · Word · EPUB** | Hybrid native `.md` + selective SVGs, paginated print, editable Word documents, and books. |

## What is live on `main`

The web canvas is an embeddable component (`<bp-agility>`), and the email, terminal, field, and check modules are tested plain JavaScript (no build step). `npm run dev` serves the standalone editable page at `http://127.0.0.1:4173/` and its live page at `/live`; Barkpark's publish wall is next.

| Part | Available today |
| :--- | :--- |
| **Web canvas** | `<bp-agility>` supports wide and phone layouts, pointer drag & resize, keyboard moves, selection, and one-step undo. [Web component](src/element/bp-agility.js) |
| **Live document fields** | Bind canvas blocks to typed fields, infer types from sample values, add fields, and keep linked blocks in sync on every edit. [Schema](src/ops/field-schema.js) · [Live sync](src/core/field-live-sync.js) |
| **Email** | Converts web sections into client-safe email HTML, builds desktop/phone previews, and flags client quirks. [Preview](src/core/mail-preview.js) · [Renderer](src/ops/mail-render.js) · [Compatibility](src/ops/mail-compat.js) |
| **Terminal** | Lays sections out into terminal cells with reading order, Tab/arrow focus, scrolling, and terminal art with text fallback. [Layout](src/ops/tui-transform.js) · [Focus](src/core/tui-flow.js) · [Renderer](src/ops/tui-render.js) · [Art](src/ops/tui-art.js) |
| **Editor shapes & checks** | Core switches between page, email, terminal, and Word-like document flows over the same content — with layout, accessibility, and rollback checks. [Profiles](src/core/shell-profile.js) · [Checks](src/core/surface-parity.js) · [History](src/history/taste-journal.js) |

## Proof and feel

- **A judge that didn't build the page:** renders output in headless Chrome and checks overflow, contrast, reading order, and canvas-vs-page drift against 10 deliberate faults. [Judge](judge/judge.mjs)
- **12 feel laws + 23 fast checks:** cover drag, resize, keys, undo, and latency. Every check runs against a planted defect to prove it catches bugs. [Feel laws](feel/laws.json) · [Verification](CONTRIBUTING.md#the-verification-core)
- **Pins over silent magic:** our first phone-layout test showed a plain stack beat every smart auto-layout guesser (`59.9%` vs `56.7%`), so your pinned layout stays the truth and derived layouts are only suggestions. [Layout rules](docs/SEAMS.md#seam-1-the-place-layout-on-the-section)

## Quick start

Plain JavaScript modules with Node.js 22+ and no build step:

```sh
npm ci
npm run dev   # the editable page at http://127.0.0.1:4173/, its live page at /live
npm test
```

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

<p><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/park-dark.svg"><img src="docs/brand/park-light.svg" width="768" alt="Kyoto Sakura Garden with Mount Fuji, a five-story pagoda, sakura trees, and Seigaiha waves"></picture></p>

---

Agility Editor is part of [Barkpark](https://github.com/FRIKKern/barkpark), an open-source CMS you host yourself. The [house mark](docs/brand/mark.svg) shows Maske mid-leap in Barkpark's knitted letters, with a single rose stitch for his tongue.

[Apache 2.0 licence](LICENSE) · [Attribution](NOTICE)
