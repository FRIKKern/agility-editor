<h1><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/agility-dark.svg"><img src="docs/brand/agility-light.svg" width="768" alt="Agility Editor, a Barkpark project"></picture></h1>

<p><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/roadmap-dark.svg"><img src="docs/brand/roadmap-light.svg" width="768" alt="Agility milestones. Maske sprints and jumps in 17 frames, with a still pose for reduced motion."></picture></p>

**Agility Editor is an open-source visual editor for Barkpark. Design on a Web canvas and reuse the same content in email and in the terminal.**

Three things matter most.

1. Design for desktop and phone, and connect canvas blocks to reusable document fields. [What is live on `main`](#what-is-live-on-main)
2. Start with a reversible layout for each format, then refine it for that format. [Safe Checkpoint before Creative Endeavour](#safe-checkpoint-before-creative-endeavour)
3. Check the reading order, accessibility and layout before publishing. [Proof and feel](#proof-and-feel)

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/surface-decree-dark.svg"><img src="docs/brand/surface-decree-light.svg" width="768" alt="Surface Decree. Web authoring leads to Stage 1 Safe Checkpoint, then Stage 2 Creative Endeavour. Tier 1 covers Web, Email and TUI. Tier 2 covers Markdown with SVG, PDF and print, Word (DOCX) and EPUB."></picture>

## One block, graceful surfaces

A Universal Block carries its content, meaning, field bindings and style token names. The section holds its layout for each screen size and keeps a reading order that travels with the content.

| Tier | Surfaces | Scope |
| :--- | :--- | :--- |
| **Tier 1** | **Web · Email · TUI** | Web authoring, email previews and rendering, and a text-based terminal interface (TUI) projection. |
| **Tier 2** | **Markdown (+SVG) · PDF / Print · Word (DOCX) · EPUB** | Planned outputs for readable Markdown with selected vector illustrations, paginated print, editable Word documents and reflowable books. |

## Safe Checkpoint before Creative Endeavour

1. **Stage 1 · Safe Checkpoint.** Build a repeatable, reversible layout that preserves reading order and field bindings. Use each format’s own layout rules for spacing, contrast and emphasis.
2. **Stage 2 · Creative Endeavour.** Compare a candidate with the Web original and refine it for the target format. Keep the checkpoint available so an editor can go back. [Design decision](docs/decisions/0008-universal-block-and-graceful-surface-translation.md)

## What is live on `main`

The Web canvas is embeddable. Email and terminal support, document flow and the other editor profiles are available as library modules. Tier 2 exports and Barkpark’s publish integration are planned.

| Capability | Available today |
| :--- | :--- |
| **Web canvas** | `<bp-agility>` supports wide and compact layouts, pointer and keyboard movement, edge resizing, selection, and undo. [Web component](src/element/bp-agility.js) |
| **Email** | Convert Web sections to email HTML, plan desktop and mobile previews with inbox preview text, and flag client compatibility issues. [Email preview](src/core/mail-preview.js) · [Renderer](src/ops/mail-render.js) · [Compatibility](src/ops/mail-compat.js) |
| **Terminal** | Project sections into terminal cells, plan reading order, keyboard focus and scrolling, and render text frames. Render TrueColor terminal art with a text fallback. [Projection](src/ops/tui-transform.js) · [Flow](src/core/tui-flow.js) · [Renderer](src/ops/tui-render.js) · [Terminal art](src/ops/tui-art.js) |
| **Document fields** | Bind blocks to typed fields, infer types from sample values, validate with presets, and plan schema changes. Live sync applies an edit to the field and updates linked blocks. [Schema](src/ops/field-schema.js) · [Type inference](src/model/field-infer.js) · [Presets](src/model/field-presets.js) · [Live sync](src/core/field-live-sync.js) |
| **Editor profiles** | Plan switches between page builder, email composer, terminal workspace and Word-style document profiles over the same content. The core can project a canvas section into document reading flow and back. [Profiles](src/core/shell-profile.js) · [Document flow](src/core/doc-flow.js) |
| **Surface parity and accessibility** | Check email and terminal projections for content, reading order and field binding fidelity. Audit headings, accessible names, media descriptions and keyboard focus across Tier 1. [Surface parity](src/core/surface-parity.js) · [Accessibility audit](src/core/a11y-audit.js) |
| **Stage 1 ↔ Stage 2** | Compare layout and reading order, validate email and terminal adaptations, and record reviewed revisions in a journal that can roll back to the checkpoint. [Compare](src/core/taste-compare.js) · [Translate](src/core/taste-translate.js) · [Journal](src/history/taste-journal.js) |

## Proof and feel

- The independent judge checks measured layouts for overflow, contrast, reading order and differences between canvas and rendered output. Its mutation suite tests ten deliberate faults. [Judge](judge/judge.mjs)
- The editor’s 12 feel laws cover details such as keyboard movement, undo and response time. The repository’s 23 fast checks each run against a deliberate defect to show they can catch it. [Feel laws](feel/laws.json) · [Verification guide](CONTRIBUTING.md#the-verification-core)
- Saved layouts take priority. The editor offers derived layouts as suggestions the author can adjust. [Layout rules and compact-layout benchmark](docs/SEAMS.md#seam-1-the-place-layout-on-the-section)

## How it works

The editor is written in JavaScript modules and has no build step. The Web component sits on a headless core that handles layout, edit operations and history. The embedding host supplies the draft and handles accepted edits. [Embed contract](docs/SEAMS.md#seam-4-the-elements-embed-contract)

### Quick start

With Node.js 22 or later, install the pinned dependencies and run the tests.

```sh
npm ci
npm test
```

[Contributing guide](CONTRIBUTING.md) · [Security policy](SECURITY.md)

<p><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/park-dark.svg"><img src="docs/brand/park-light.svg" width="768" alt="Kyoto Sakura Garden with Mount Fuji, a five-story pagoda, sakura trees, and Seigaiha waves"></picture></p>

---

Agility Editor is part of [Barkpark](https://github.com/FRIKKern/barkpark), an open-source content management system you can host yourself. The [house mark](docs/brand/mark.svg) shows Maske in motion. The knitted wordmark catches him mid-leap, with a single rose stitch for his tongue.

[Apache 2.0 licence](LICENSE) · [Attribution](NOTICE)
