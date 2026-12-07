# 0008 Universal Block and graceful surface translation

Status: accepted, 2026-12-07 (owner direction).

**Decision.** Agility Editor is the heart of Barkpark: a single, honest editor built on a **Universal Block** format
that transcends surfaces gracefully. Authors work natively as **Web** — true 1:1 WYSIWYG where visual canvas elements
bind directly to document fields (such as a heading bound to `doc.title`) and where authors can add new fields to the
document type directly from the canvas. Everything else adapts cleanly from that same canonical model.

**One engine, many authoring shapes.** Because the core (`model`, `ops`, `history`, `geometry`, `core`) is headless and
Universal-Block-native, shaping the chrome and constraints slightly differently turns the same editor into a page
builder, an email composer, a terminal editor, or a Word-like document editor. We do not build separate editors or
siloed formats for each shape.

**Focused surfaces, zero format bloat.** We reject sprawling, brittle format-requirement checklists and esoteric parser
matrices. Surface support progresses in two strict tiers:

- **Tier 1 (focus now):** **Web** (canonical authoring and live surface), **Email**, and **TUI** (sharing the headless
  core over Vercel `tui` and `@barkpark/tui-kit`).
- **Tier 2 (after Tier 1):** **Markdown** (hybrid native `.md` + selective crisp SVGs), **PDF / Print**, **Word
  (DOCX)**, and **EPUB**.

Long-tail wiki dialects, config-file converters, and unrelated format sprawl are out of scope. Companion repositories
(`portable-doc` and `fluid-editor`) exist to serve Agility Editor and these surfaces — never to accumulate format
bloat.

**Safe checkpoint before creative endeavour.** Adapting a Web-authored Universal Block to Email, TUI, Markdown, PDF,
Word, or EPUB happens in two explicit stages so translations are both dependable and inspired:

1. **Stage 1 — Safe Checkpoint (guardrails).** Every adaptation first lands on a deterministic, reversible checkpoint
   that guarantees decent output on the target surface without human intervention. The checkpoint enforces two
   structures at once: **art** (visual rhythm, typography scale, spacing, focal points, contrast) and **sophisticated
   logical order for a reader** (semantic flow, heading hierarchy, intact `element <-> doc.field` bindings). Nothing
   ships broken; the checkpoint is always readable and publishable as-is.
2. **Stage 2 — Creative Endeavour (translate with taste).** Once anchored at the Safe Checkpoint, both humans and
   agents are actively encouraged to push beyond mechanical conversion. Agents do not blindly trust a deterministic
   translation: they read the author's intention — emphasis, pacing, visual weight, relationship between elements — and
   craft the target surface so it fits its medium as naturally as possible and remains **spiritually 1:1** whenever
   literal pixel-for-pixel fidelity is impossible. **Taste beats dogma:** if a literal translation of a flourish would
   look ridiculous on a target medium, omit that non-essential aspect cleanly or reinterpret it in a genuinely charming,
   medium-native way (such as crisp half-block TrueColor pixel art in TUI, or selective embedded SVGs paired with
   clean, readable native prose in Markdown — never forcing an entire `.md` document to become an SVG). Because Stage 1
   is a reversible checkpoint, creative divergence is safe and easy to diff or roll back without losing content or field
   bindings. **Visual side-by-side inspection is the translation loop:** Stage 2 agents render the target surface beside
   the canonical Web source, visually inspect the pair for awkwardness or drift, and iterate — refining toward true 1:1
   craft or omitting ridiculous flourishes — until the two surfaces feel genuinely akin.

**Shared principles across aspect-ratio kin.** Surfaces do not learn in isolation. Formats with alike aspect ratios
share general behavioural principles so lessons learned on one surface immediately elevate its kin:

- **Wide canvas (`24-col` / landscape):** Web Wide ↔ Wide TUI (`160×48`) ↔ Landscape Print/Word share asymmetric split
  proportions, visual counterweights, and focal balance.
- **Columnar sheet (`~600–900px` portrait):** Desktop Email ↔ Hybrid Markdown + SVG ↔ Portrait PDF/Print ↔ Word share
  centered reading-column pacing, editorial hero lockups, and typographic rhythm.
- **Compact flow (`360–430px` / narrow):** Compact Web ↔ Mobile Email ↔ Narrow TUI (`80-col`) ↔ EPUB ↔ Stage 1 pure
  Markdown share pinned reading-order stacks and zero-clip hierarchy.

**Why.** Rigid mechanical converters produce lowest-common-denominator output that pleases no medium, while unbounded
format lists drain focus away from craft. Starting from Web-native Universal Blocks, landing every surface on a
structured Safe Checkpoint, and then inviting taste-driven creative adaptation gives Barkpark an editor that feels
effortless to author in and genuinely native wherever the work travels.

**Held by.** Headless core layering (`src/` imports stay leftwards, zero DOM in `model`/`ops`/`history`/`geometry`/`core`),
deterministic surface projections with reversible checkpoints in `history`, intact document-field bindings across
surfaces, and the `judge/` gate verifying that Stage 1 checkpoints stay free of layout and reading-order faults.
