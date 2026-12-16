# Website starters

Two starters that serve a site of Agility pages: the site ([docs/SITE.md](../docs/SITE.md)) says what each path is,
and each page is drawn by the editor's renderer between the site's header and footer, its own sections read from
Barkpark with `PAGE_QUERY` ([docs/PAGE-SHAPE.md](../docs/PAGE-SHAPE.md)). The site is the `site` document
`AGILITY_SITE_ID` names in Barkpark, read with `fetchSite`, or the sample [`site.mjs`](site.mjs) when it is unset
([`site-source.mjs`](site-source.mjs)).

```
AGILITY_SITE_ID ──► set: fetchSite(id) ── 200 site │ 404/422/500/502 refused, never the sample
                └─► unset: site.mjs
request path ──► loadSitePath(site, path) ──► routeSite: the site's paths, redirects, sitemap
                                          ├─► fetchPage: PAGE_QUERY by the page's id (a page with no sections)
                                          └─► renderPageShape: header │ main │ footer, html + css
   200 page │ 301/302/307/308 Location │ 200 /sitemap.xml │ 404 │ 422 findings
   Next  app/[[...path]]/route.js        Astro  src/pages/[...path].astro + src/pages/sitemap.xml.js
```

| Path in the sample `site.mjs` | Answer |
|---|---|
| `/`, `/about` | The page from Barkpark (ids `home`, `about`) between the shared header and footer |
| `/launch` | A draft: 404, or drawn and marked `noindex` in a drafts preview |
| `/home`, `/about-us` | `301` to `/`, `308` to `/about` |
| `/sitemap.xml` | Every published page that is not `noindex`, at `baseUrl` |

| Variable | Meaning |
|---|---|
| `AGILITY_SITE_ID` | Optional; the `site` document to serve. Unset, the sample `site.mjs` is served |
| `AGILITY_API_URL` | Barkpark's base URL, https (http only on this machine) |
| `AGILITY_DATASET` | The dataset that holds the pages and the site |
| `AGILITY_API_VERSION` | Optional; `2025-02-19` when unset |
| `AGILITY_PERSPECTIVE` | Optional; `published` when unset, `drafts` for a preview (the draft site and draft pages show, marked `noindex`) |
| `AGILITY_READ_TOKEN` | Optional bearer token for a private dataset |

A path that is not on the site is a 404. A site or page that breaks its type is never drawn: the build or the
request fails with its findings. So does a site `AGILITY_SITE_ID` names that Barkpark cannot give: missing (404),
broken (422), settings that cannot make a query or a `drafts.` id outside a preview (500), or Barkpark down (502).
Next serves every path from one route handler, so each answer keeps its exact status and headers; Astro's page
returns redirects and 404s as responses, and its sitemap is an endpoint.

## Not yet proven

Neither starter has been built with its framework: the routes are tested in Node (`test/website-starters.test.mjs`,
`test/site-render.test.mjs`); Next's route handler runs as is, and the Astro route's `.astro` file is read, not
compiled. Both import the renderer from this repo's `src/` by relative path, so they run inside this repo until the
renderer is published as a package. A fully static export cannot send a redirect's status; it needs a server or the
host's own redirects. The live site path is tested against a stand-in Barkpark (`test/starter-site-fetch.test.mjs`),
not a running one.
