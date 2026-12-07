<h1><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/agility-dark.svg"><img src="docs/brand/agility-light.svg" width="777" alt="Agility Editor"></picture></h1>
<p><sub>a <a href="https://github.com/FRIKKern/barkpark">Barkpark</a> project</sub></p>
<p><img src="docs/brand/roadmap.svg" width="768" alt="Agility roadmap: milestones M0 to M6, how many of each one's criteria are met, and the dog jumping at the milestone now moving. Drawn from docs/roadmap.json."></p>

**One Universal Block, authored natively as Web, that transcends surfaces gracefully — backed by proof before publish and elevated with taste.**

Agility Editor is the heart of [Barkpark](https://github.com/FRIKKern/barkpark), the open-source CMS you run yourself. Authors build in true **1:1 WYSIWYG** on a tactile Web canvas, bind any visual element straight to a document field (`Heading ↔ doc.title`), and create new fields on the document type right from the canvas. Because the core is headless and placement lives on the section rather than inside the block, shaping the shell slightly differently turns the exact same engine into a page builder, an email composer, a terminal editor, or a **Word-like document workspace**.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/surface-decree-dark.svg"><img src="docs/brand/surface-decree-light.svg" width="768" alt="The Surface Decree: Universal Block authored natively as Web in Agility Editor, landing first on a Stage 1 Safe Checkpoint structured in art and logical reader order, then elevated through Stage 2 Creative Endeavour into Tier 1 (Web, Email, TUI) and Tier 2 (Markdown with selective SVGs, PDF/Print, Word, EPUB)."></picture>

Four principles guide everything here ([ADR 0008](docs/decisions/0008-universal-block-and-graceful-surface-translation.md)):

1. **[Universal Block, two focused tiers](#one-block-graceful-surfaces).** **Tier 1 (now):** **Web · Email · TUI** (Vercel `tui` + `@barkpark/tui-kit`). **Tier 2 (next):** **Markdown** (hybrid native `.md` + selective crisp SVGs) · **PDF / Print** · **Word (DOCX)** · **EPUB**. Zero esoteric format bloat.
2. **[Safe Checkpoint before Creative Endeavour](#safe-checkpoint-before-creative-endeavour).** Every surface adaptation lands first on a reversible, guaranteed-decent checkpoint structured in both **art** and **sophisticated logical order for a reader**. From there, humans and agents iterate side-by-side with visual inspection — pursuing real 1:1 craft across **aspect-ratio kin**, and letting taste beat dogma whenever a literal flourish would feel awkward on a medium.
3. **[Proof before publish](#proof-and-feel).** Every rule is a law with a check and a *planted defect*. A separate judge grades the page across five widths and hostile content before Barkpark's fail-closed publish wall opens.
4. **[Feel you can measure](#proof-and-feel).** Drag, resize, keyboard navigation, and undo are tested against recorded gesture laws, building on the proven interaction mechanics ported from [Fluid Editor](https://github.com/FRIKKern/fluid-editor).

**Contents:** [Surfaces](#one-block-graceful-surfaces) · [Safe Checkpoint → Taste](#safe-checkpoint-before-creative-endeavour) · [Proof & Feel](#proof-and-feel) · [What is live on `main`](#what-is-live-on-main) · [Budgets & Comparison](#budgets) · [Architecture & Quick Start](#how-it-works)

---

## One block, graceful surfaces

Traditional editors trap you in a false choice: pixel-locked page builders that break the moment content leaves the browser, or rigid structured forms that make visual design painful. Agility splits content into **four clean planes** — content and meaning travel with the block, arrangement belongs to the section frame, and appearance resolves from design tokens on arrival.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/universal-block-dark.svg"><img src="docs/brand/universal-block-light.svg" width="768" alt="The universal block: a section owns arrangement per frame, while content, meaning, bindings and token names travel cleanly to every surface."></picture>

| Tier | Surfaces | Role |
| :--- | :--- | :--- |
| **Tier 1 (focus now)** | **Web · Email · TUI** | Canonical 1:1 WYSIWYG authoring on Web, client-safe hybrid Email, and live 1:1 terminal editing over Vercel `tui` + `@barkpark/tui-kit`. |
| **Tier 2 (next)** | **Markdown (+SVG) · PDF / Print · Word (DOCX) · EPUB** | Readable native `.md` paired with selective crisp SVGs for visual moments (never an all-SVG wall), print typography, editable office docs, and reflowable books. |
| **Aspect-ratio kinship** | **Wide** (`Web ↔ TUI`) · **Sheet** (`Email ↔ MD ↔ PDF/Word`) · **Compact** (`Phone ↔ Narrow TUI ↔ EPUB`) | Surfaces with alike geometry share behavioural principles and learn directly from one another instead of reinventing isolated converters. |

## Safe Checkpoint before Creative Endeavour

Translating a Web-authored Universal Block to another surface happens in **two explicit stages** so every output is both dependable and genuinely expressive:

- **Stage 1 — Safe Checkpoint (guardrails):** deterministic transforms always produce a shippable, reversible anchor structured simultaneously in **art** (rhythm, spacing, focal balance, contrast) and **sophisticated logical order for a reader** (clean heading outline, reading sequence, intact `element ↔ doc.field` bindings).
- **Stage 2 — Creative Endeavour (translate with taste):** anchored safely at Stage 1, humans and agents run an **iterative side-by-side visual inspection loop** — rendering the target surface beside the canonical Web source, critiquing honestly, and refining until the two feel truly 1:1 (or spiritually 1:1 when the medium differs). **Taste beats dogma:** if a literal translation would look awkward on a surface, omit that non-essential flourish cleanly or reinterpret it in a charming medium-native way (such as crisp TrueColor half-block art in TUI, or selective light/dark SVGs embedded alongside clean prose in Markdown).

## Proof and feel

- **A judge that did not build the page** verifies every publish revision across five widths (`360–1440px`) and hostile stress conditions (40% longer copy, 3× headings, RTL, 200% zoom, missing images) before Barkpark's fail-closed publish wall opens.
- **Hands and agents speak one op language.** A pointer drag, a keyboard move, a schema field binding, and an AI edit are all typed, reversible `Patch` ops fenced on revision. Agents propose and refine; named people publish ([ADR 0007](docs/decisions/0007-ui-sdk-is-the-agent-contract.md)).
- **Evidence before assumptions.** Early on we ran a kill-test on 370 real sections (1,477 blocks) to see if phone layouts could be silently guessed from desktop layouts: the plain stack beat tuned heuristics (`59.9%` vs `56.7%`). That single measurement gave Agility one of its strongest rules — **author pins stay the truth, and derived frames are honest suggestions you can accept or refine.**

<details>
<summary>View the M0 deriver kill-test chart and methodology</summary>

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/deriver-kill-test-dark.svg"><img src="docs/brand/deriver-kill-test-light.svg" width="768" alt="Deriver kill-test on 370 Fluid Engine sections: plain stack baseline B0 59.9%, tuned D2 56.7%, D1 53.5%, D3 51.5%."></picture>

<sub>Measured 6 December 2026 on `fluid-editor@7cc8811` and verified by an independent reviewer. Pins stay canonical; derived compact layouts are suggestions unless a future deriver beats the baseline on the held-out set.</sub>
</details>

## What is live on `main`

Agility is moving quickly in small, independently reviewed pull requests — all eight layered modules under `src/` are already on `main`:

| Capability | Status on `main` |
| :--- | :--- |
| **Headless Universal Block core** (`model`, `ops`, `history`, `geometry`, `core`) | **Live** — atomic history batches, coalesced typing undo, reversible `turn-into`, attributed agent edits, responsive frames, focal crop, `STRESS-1` checker, relation planning |
| **1:1 Document Field Bindings** (`element ↔ doc.field` + dynamic schema ops) | **Live** — reversible field binding ops + BarkUI inspector controls |
| **Web Canvas & Chrome** (`<bp-agility>`, pointer move & resize, BarkUI controls) | **Live** — pointer drag-to-move, edge resize handles, multi-select, BarkUI redo & publish request controls |
| **Independent Judge & Planted-Defect Checks** (`judge/`, `scripts/check.mjs`) | **Live** — 23 fast checks (each proven to fail its own planted defect), 12 feel laws, 5-width 1px canvas-vs-live parity, 10-fault mutation suite |
| **Tier-1 Surface Expansion & Live Publish Wall** (TUI 1:1 parity, Email, Taste Layer 2, Barkpark wall) | **In active build** (M1 → M2) |

## Budgets

| Budget | Target | Current state |
| :--- | :--- | :--- |
| **Undo** | One atomic step per gesture or coalesced typing burst | Pure core & batch history live; browser gesture capture in M1 |
| **Drag & typing latency (4× CPU)** | Measured against planted latency laws (`LAT-1`, `LAT-2`) | Laws & planted defects live in `feel/`; capture verification in M1 |
| **Contrast (chrome & default skins)** | 7:1 text (AAA); 3:1 non-text | Judge colour-pair verification live; BarkUI token upgrades active |
| **PR verification** | Fast checks `< 60 s` (no browser); judge `< 5 min` | Fast check suite runs all 23 checks in `< 2 s` on every PR |
| **Published page** | Zero script by default; layout shift `≤ 0.02` | Enforced by the Barkpark publish wall & compiler (M1/M2) |

### Agility and the alternatives

| | **Agility** | **Squarespace Fluid Engine** | **Sanity + Portable Text** |
| :--- | :--- | :--- | :--- |
| **Authoring feel** | 1:1 WYSIWYG grid per frame; rows grow cleanly with content | Fixed-row grid; long text can clip or overlap | Form-first; visual layout left to each front end |
| **Live document schema** | Bind canvas elements to fields & add new fields inline | Closed page model | Strong typed schema, decoupled from visual canvas |
| **Multi-surface craft** | Universal Block → Safe Checkpoint → Visual Taste Loop (`3+4` tiers) | Web-only on Squarespace | Portable Text (strong model; no visual surface adaptation) |
| **Pre-publish proof** | Independent judge + fail-closed publish wall | No layout proof | Field validation only |
| **Ownership** | Open-source ([Apache-2.0](LICENSE)), self-hosted on Barkpark | Hosted SaaS | Hosted Content Lake |

**Honest trade-offs.** Squarespace and Sanity are battle-tested in production today; Agility is actively advancing through M1 toward Barkpark's own live home page. Proof adds a bounded check step before publish, and self-hosting Barkpark means you own your infrastructure and backups. "Agility" is a working name pending trademark clearance before public release.

## How it works

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/architecture-dark.svg"><img src="docs/brand/architecture-light.svg" width="768" alt="Architecture: bp-agility canvas and agents send typed Patch ops to a Barkpark draft; an independent judge returns a proof bundle; the fail-closed publish wall releases clean revisions to Web, Email, TUI, and Tier 2 surfaces."></picture>

Zero build step. Imports inside `src/` flow strictly leftwards, and `judge/` is graded independently from `src/`:

```
src/      the editor, pure ES modules (imports go leftwards only):
          model ← ops ← history ← geometry ← core ← canvas ← chrome ← element
feel/     the 12 feel laws, planted defects, corpus, and signed captures
judge/    independent grader: 5-width 1px parity, 10-fault mutation suite
fe/       Fluid Editor provenance ids at a pinned commit
scripts/  check.mjs: 23 parallel checks, every check verified against its plant
docs/     decisions (ADR 0001–0008), journeys, seams, and generated scoreboard
```

### Quick start

Requires Node `>= 22`. Run the full planted-defect check suite and test runner:

```sh
node scripts/check.mjs
node --test
```

People and coding agents contribute through the same standard: one focused behaviour per PR, green checks and tests, and an independent review ([CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md)).

**Licence and art.** [Apache-2.0](LICENSE); see [NOTICE](NOTICE). Proven pure modules ported from [Fluid Editor](https://github.com/FRIKKern/fluid-editor) carry the same licence; third-party captures are never copied. The mark is Barkpark's house art: Maske the dog leaping an agility jump in BARKPARK's knitted letters, with the single rose stitch for the tongue.
