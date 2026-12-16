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
