# The site

A site is pages at paths, the header and footer they share, and redirects. One value holds all of it:

```
site ─┬─ baseUrl        https://site.example        (an HTTPS origin, no trailing slash)
      ├─ globalSections { header?, footer? }        (Seam 1 sections)
      ├─ pages[]        { id, path, title, sections?, globals?, draft?, noindex?, lastmod? }
      └─ redirects[]    { from, to, status: 301 | 302 | 307 | 308 }
```

| Piece | Where | What it does |
|---|---|---|
| Type and findings | `src/model/site.js` | `readSite` copies the value as JSON data and lists every way it breaks the type; `composePage` draws header, page, footer |
| Redirects | `src/model/site-redirects.js` | sources, destinations, statuses, chains and loops |
| Paths | `src/model/site-paths.js` | one leading `/`, dot segments resolved, no query, fragment, space or control character |
| Sitemap | `src/model/sitemap.js` | published pages that are not `noindex`, at `baseUrl`, in pathname order |
| Routing | `src/core/site-route.js` | one request path → sitemap, redirect, page or missing |
| Starters | `src/canvas/site-render.js` | one request path → status, headers and body; see below |
| Dev server | `scripts/lib/dev-site.mjs` | the editor's draft is the home page; see below |

## Rules

- **Data.** A site is JSON data: a getter, proxy, cycle, hole or `undefined` is a `site-data` finding, and hosts
  route the copy `readSite` made, never the value they were given.
- **Pages.** Ids and paths are unique; `/sitemap.xml` is reserved; no path resolves to `//host`. `lastmod` is a real
  W3C date.
- **Global sections.** A page shows every global section unless `globals` names the ones it wants (`[]` for none).
  Every section a page shows, the header and footer too, has its own id.
- **Redirects.** A source is a page-free path, given once. A destination is a `/path` or an HTTP(S) URL. One that
  leads to another source is a `redirect-chain`; one that comes back is a `redirect-loop`. Both are refused: a reader
  follows one redirect, to a page.
- **Drafts.** `draft: true` pages are never in the sitemap and are missing unless the host previews drafts.

## From Barkpark

A site is one stored document of `_type == "site"` that holds the keys above. `SITE_QUERY` in
[`src/core/site-fetch.js`](../src/core/site-fetch.js) reads it by `$id` in the site type's own keys:

```
stored site document ──SITE_QUERY($id)──► site ──readSite──► the copy a host routes
   (_type "site")       any GROQ engine
```

- **Absent, never null.** GROQ answers `null` for a missing attribute, so every optional key (`globalSections`,
  `redirects`, the header and footer, and each page's `draft`, `noindex`, `lastmod`, `sections`, `globals`) is
  projected only when `defined`. A key stored as `null` is left out the same way.
- **Only the type's keys.** Pages keep `id`, `path`, `title` and those optional keys; redirects keep `from`, `to`,
  `status`; global sections keep `header` and `footer`. A stored `_key`, `_type` or any other key never reaches a host.
  Sections come back as stored.
- **Drafts.** Under `published`, Barkpark's default, a site that was never published is `null`. `drafts` lays the
  draft over it with `id` still the published id; `raw` reads `drafts.<id>` by that id.

`fetchSite(siteId, { config, env, fetch })` sends it to Barkpark's query URL with the settings `fetchPage` reads
([PAGE-SHAPE.md](PAGE-SHAPE.md)): `config`, or `siteConfig(env)`. It never throws or rejects. Its options,
settings, env and answer are read through property descriptors, so none of their getters runs. A proxy's traps do
run, and one that throws is caught and refused like any other bad value:

| Answer | Result |
|---|---|
| a site | `200` with `site`, the copy `readSite` made |
| `null` | `404` (`site-missing`) |
| breaks the site type | `422` with the findings of `validateSite` |
| settings or id that cannot make a query | `500` (`config`); an id is a Barkpark document id, at most 128 characters |
| Barkpark unreachable, not `ok`, not JSON, no `result`, or a response whose `ok`, `status` or `json` throws | `502` (`fetch`) |

Held by: `test/site-fetch.test.mjs` (the query over stored documents through groq-js in every perspective, and each
answer). The starters read their site with it when `AGILITY_SITE_ID` is set (below).

## On the dev server

| Request | Answer |
|---|---|
| `GET /site/<path>` | the page with its header and footer; `?frame=compact\|wide` as on `/live`; drafts marked `noindex` |
| `GET /site/<redirect source>` | the redirect, its local target kept under `/site` |
| `GET /sitemap.xml` | the sitemap |
| `GET /api/site` | `{ site, rev, findings }` |
| `PUT /api/site` | `{ site, rev }`: 200 when it validates, 422 with findings, 409 on a stale `rev` |

The page whose id is `m1-page` always shows the editor's draft. A draft edit that breaks the site (a section id a
global section already has) makes its pages and sitemap answer 500 with the findings until it is fixed.

## In the website starters

`loadSitePath(site, path, { config })` answers one request path as a host sends it, and never throws. An app that
installs the package gets it from `@agility/editor/render` ([SDK.md](SDK.md#draw-a-page-for-visitors)). The Next and
Astro starters ([`starters/`](../starters/README.md)) serve one site with it, chosen by
[`starters/site-source.mjs`](../starters/site-source.mjs):

| `AGILITY_SITE_ID` | Site served |
|---|---|
| unset or blank | the sample [`starters/site.mjs`](../starters/site.mjs); Barkpark is not asked for a site |
| a site document id | `fetchSite(id)` with the settings pages are read with, in the same perspective; every answer but `200` refuses every path and fails the build with fetchSite's status and findings (`404`, `422`, `500`, `502`), never the sample |
| a `drafts.` id | refused (`500`) before Barkpark is asked unless `AGILITY_PERSPECTIVE` reads a preview |

A mistyped perspective (`Published`) is a `500` too, so a draft site is never read by a starter that did not ask
for one. In a preview every page of a Barkpark site is `noindex` (the robots meta and `X-Robots-Tag`) and left out of
the sitemap: the query's answer does not say whether a draft was laid over the site, so none of it is indexed.

| Path | Answer |
|---|---|
| a page | `200`: `body` is the header, the page's sections in a main, then the footer, each its own landmark, with `title` and `css` for the document the starter writes; a page with no `sections` is read from Barkpark by its id with `PAGE_QUERY` |
| a draft or `noindex` page | as a page, with `noindex` (the starter writes `<meta name="robots" content="noindex">`) and `X-Robots-Tag: noindex`; a draft only when `config` reads a drafts perspective |
| a redirect source | its `301`, `302`, `307` or `308` and a `Location` the URL parser wrote, no body |
| `/sitemap.xml` | `200` `application/xml`, as `buildSitemap` writes it |
| anything else | `404` |
| a site or page that breaks its type | `422` with its findings, nothing drawn; a Barkpark that fails is its `500` or `502` |

Pages carry `Content-Security-Policy: script-src 'none'`: the renderer writes no script.
