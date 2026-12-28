# The page shape

Status: **version 1, additive only.** A later version adds keys; a key is never renamed or given a new meaning.

A site reads an Agility page from Barkpark with one GROQ query and gets one documented shape back. The query is
`PAGE_QUERY` in [`src/core/page-shape.js`](../src/core/page-shape.js); `pageShapeFindings` in the same file checks a
value against this page and names each way it breaks it, and `readPageShape` gives the value back with each section
read as seam 1 v1, which is what `renderPageShape` and `pageSection` draw.

```
stored page document ──PAGE_QUERY($id)──► page shape ──► renderer (site, /live)
   (_type "page")      any GROQ engine                    derives unpinned frames itself
```

## The query

```groq
*[_type == "page" && _id == $id][0]{
  "id": _id,
  "draft": coalesce(_originalId, _id) in path("drafts.**"),
  "rev": _rev,
  "updatedAt": _updatedAt,
  "sections": coalesce(sections, []),
  "fields": coalesce(fields, []),
  defined(values) => { "values": values },
  "readingOrder": coalesce(sections[].blocks[].id, [])
}
```

Send it to Barkpark's query URL, `GET|POST …/v{apiVersion}/data/query/<dataset>`, with `$id` set to the page's
published id. `@sanity/client` and `next-sanity` send it unchanged.

## The shape

| Key | Type | Meaning |
|---|---|---|
| `id` | string | The page's id: its published id under `published` and `drafts`, the id read under `raw` |
| `draft` | boolean | `true` when the answer is a draft (`drafts.<id>`), `false` when it is the published page |
| `rev` | string | The revision answered; the same revision a proof bundle (seam 3) proves |
| `updatedAt` | string or null | When the store last changed the page; `null` when it set no time |
| `sections` | section[] | The page's sections exactly as stored: seam 1 sections ([SEAMS.md](SEAMS.md)) |
| `fields` | field[] | The page's own fields, which blocks bind to |
| `values` | object, or missing | What the fields hold now, by field name: a heading filled from `hours` shows `values.hours`, one filled from `hero.title` shows `values.hero.title`. A block inside another one doesn't use it. Missing when the page stores none, or `null` |
| `readingOrder` | string[] | Every block id, section by section, in block order (seam 1 rule 8) |

The table follows the projection order. Barkpark can serialize object keys in a different order. Read them by
name. Array order matters, including the order of blocks in `readingOrder`. A page that stores no sections or
fields gets `[]`, never a missing key. Only `values` can be missing.

One of a section's own blocks shows what its field holds in `values`. When the field is missing there, or `null`, its
`binding.fallback` takes that place, and without one the block is left out. An empty text is a value: the block is left
out. So is a block that still has nothing it can show, such as a link without a usable address. Two kinds differ:

- A block inside another one, such as in a tab, a card or a column, doesn't use `values`. It takes its
  `binding.fallback`, and is left out without one.
- A code block that stores `code` or `value` shows that, not the words from the field or the fallback.

What each value must be, as `pageShapeFindings` checks it:

- **`updatedAt`** is an ISO 8601 timestamp: `YYYY-MM-DDTHH:MM:SS`, an optional fraction of up to nine digits, then
  `Z` or an offset `±HH:MM`, naming a real instant (no 30 February, no hour 24). A date alone, a time without a zone
  or a number is not one.
- **A section** is an object whose `blocks` is a list of objects, each with a nonempty `type` and an `id` no other
  block in that section has. Section ids differ across the page. Its `layout` holds seam 1 v1, in either stored
  spelling ([`src/model/migrate-section.js`](../src/model/migrate-section.js)): this editor's, or Barkpark's, whose
  grid tokens are bare (`"sm"`, `"md"`, `"lg"`, and `"none"` for a gap) and whose empty relation list may be left
  out. Barkpark's is read as `token:row.s` and the like with `relations: []`. A token v1 does not draw (`"xl"`,
  `token:row.xl`, a gap token as a row), a mode or relation outside v1, or a `__proto__`, `constructor` or
  `prototype` key is a finding, never read as a default. A section whose blocks cannot be read is named by those
  findings alone, and `readingOrder` is then not compared.
- **A field** has at least `{ name, title, type }`, as the draft saves it: `name` a field path (dot-separated words of letters,
  digits, `_` and `-`, starting with a letter or `_`; never `__proto__`, `constructor` or `prototype`), `title`
  nonempty, `type` one of `string`, `text`, `portableDoc`, `image`, `url`, `boolean`, `number`. Names differ. A page
  has at most 500 fields. Other keys, such as `required` or a description, are saved as they are, and whoever reads the
  published page can read them, so put nothing private there.
- **`values`**, when it is there, is an object, never a list or `null`. What it holds isn't checked against the
  fields' types. The query gives all the page stores there, also what no block uses, and whoever reads the published
  page can read it, so put nothing private there.
- **The whole value** is plain JSON data, as a GROQ answer is: objects and dense lists, strings, finite numbers,
  booleans and null. A list with holes, a getter, a class instance, `undefined`, a cycle or a symbol key is one
  `data` finding at its path, and nothing past it is read.

`pageShapeFindings` never throws and never runs the caller's getters: it checks a copy of the data. Any value gets a
list of findings back, empty only when the value is a page shape.

## Edge cases

- **No page.** No `page` document has that id in the perspective: the result is `null`. A site answers 404. Only
  `_type == "page"` answers, so another type with the same id never does.
- **Drafts.** Barkpark's default perspective, `published`, never returns a draft, so a page that was never published
  is `null`. `drafts` lays the draft over its published twin: `id` stays published and `draft` is `true`. `raw`
  matches `drafts.<id>` by that id. Agents write only drafts (seam 2 rule 5), so a site reads `published`.
- **Derived frames.** A frame without `places` comes back without them. Nothing derived is stored or invented: the
  renderer derives the boxes from the reference frame (seam 1 rule 3), as the editor and `/live` do with
  `resolvePlaces` in `src/canvas/frames.js`.
- **Focal points.** `focal` stays on the place of the frame it belongs to (seam 1 rule 5). A place with no focal
  point has no `focal` key; it never comes back as `null`.
- **Empty sections.** A section with no blocks adds nothing to `readingOrder`.
- **Redirects, slugs, global sections and the sitemap** are not in this shape. They belong to the site type, the
  first M4 criterion; adding them later is a new version that only adds keys.

## Where it runs

The dev server answers GROQ on Barkpark's URL over its own page, dataset `verification`, id `m1-page`:

```
GET /v2025-02-19/data/query/verification?query=<PAGE_QUERY>&$id="m1-page"&perspective=drafts
```

The answer is `{ query, result, ms }`; a query that does not parse is a 400 with `type: "queryParseError"`. The
dev server never publishes, so its default perspective answers `null`. Its reader page, `/live`, is built from
this answer: it runs `PAGE_QUERY` over the draft and renders the one section it returns. The dev server evaluates
GROQ with groq-js, the reference evaluator; Barkpark runs its own engine against Sanity's GROQ test suite.

Held by: `test/page-shape.test.mjs` (the query and the key table printed here, the query over stored documents in
every perspective, and the findings) and `test/page-query.test.mjs` (the dev server's query route and `/live`).

## Where a site draws it

`renderPageShape` in [`src/canvas/page-render.js`](../src/canvas/page-render.js) draws one answer: every section in
page order, each block in reading order with the markup `/live` and `/site` draw, and one stylesheet that switches
the wide and compact frames at 48em of page text (768 px where container queries are missing). It derives unpinned
frames and keeps each frame's focal crop. It never throws and never draws a value that breaks the shape:

| Answer | Result |
|---|---|
| a page shape | `200` with `html`, `css` (wrap it in a style element), `title`, `draft` |
| with `slots` | each section in the `header`, `main` or `footer` its slot names, each a page element |
| with `headings` | each heading level in the size and line height the app gives ([SDK.md](SDK.md#heading-sizes)); a `500` when they can't be used |
| `null` | `404` |
| breaks the shape | `422` with the findings of `pageShapeFindings` |

`fetchPage` in [`src/core/page-fetch.js`](../src/core/page-fetch.js) sends `PAGE_QUERY` to the query URL above,
with settings from `AGILITY_API_URL`, `AGILITY_DATASET`, `AGILITY_API_VERSION`, `AGILITY_PERSPECTIVE` and an
optional `AGILITY_READ_TOKEN`; a failed ask is a `500` or `502` with findings. The two starters in
[`starters/`](../starters/README.md), Next and Astro, serve a site ([SITE.md](SITE.md)) through `loadSitePath`,
which reads a page that lists no sections of its own this way and draws it between the site's header and footer.
[SDK.md](SDK.md#draw-a-page-for-visitors) says what `loadSitePath` does with `values`.

Held by: `test/page-render.test.mjs`, `test/page-fetch.test.mjs`, `test/site-render.test.mjs` and
`test/website-starters.test.mjs`.

## Run the Barkpark proof

With Node available and Barkpark's test dependencies and PostgreSQL set up, run this from Barkpark's `api/`
directory. Set `AGILITY` to the absolute path of the Agility checkout.

```sh
mix test "$AGILITY/scripts/m4_page_query_test.exs"
```

[The test](../scripts/m4_page_query_test.exs) uses Barkpark's SQL sandbox. It stores a published page, an edited
draft and a page without sections or fields in the `verification` dataset. Phoenix dispatches GET requests to
`/w/agility/p/site/v2025-02-19/data/query/verification` in process, through the router and GROQ controller.

[The Node helper](../scripts/m4-page-query.mjs) supplies `PAGE_QUERY` and the M1 section alongside Barkpark's
first place golden. It checks the response bodies with `pageShapeFindings`, `readPageShape` and `renderPageShape`.
The published page and draft have different headings and revisions. The draft overlay and raw draft share a
revision but have different ids. Both sections draw in reading order. The bare page returns three empty lists.

This cross-repository test runs separately from the Node suite. The Barkpark revision used for M4 is
`656e82153dae30cc129a7fa7b458aad92ef8cb1c`.
