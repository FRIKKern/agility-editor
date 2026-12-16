# Website starters

Two starters that build a site from Agility pages: one route per page id, each page read from Barkpark with
`PAGE_QUERY` and drawn by the editor's renderer ([docs/PAGE-SHAPE.md](../docs/PAGE-SHAPE.md)).

```
AGILITY_* env ──► loadPage(id) ──► fetchPage: PAGE_QUERY on Barkpark's query URL
                               └─► renderPageShape: 200 html + css │ 404 │ 422 findings
                  Next  app/[id]/page.js        Astro  src/pages/[id].astro
```

| Variable | Meaning |
|---|---|
| `AGILITY_API_URL` | Barkpark's base URL, https (http only on this machine) |
| `AGILITY_DATASET` | The dataset that holds the pages |
| `AGILITY_API_VERSION` | Optional; `2025-02-19` when unset |
| `AGILITY_PERSPECTIVE` | Optional; `published` when unset, `drafts` for a preview (drafts are not indexed) |
| `AGILITY_READ_TOKEN` | Optional bearer token for a private dataset |
| `AGILITY_PAGE_IDS` | Comma-separated page ids a static build draws ahead |

A missing page is a 404. A page that breaks its shape is never drawn: the build or the request fails with its
findings.

## Not yet proven

Neither starter has been built with its framework: the routes are tested in Node (`test/website-starters.test.mjs`)
with the framework stubbed, and the Astro route's `.astro` file is read, not compiled. Both import the renderer from
this repo's `src/` by relative path, so they run inside this repo until the renderer is published as a package.
Routes are by page id: paths, the shared header and footer, redirects and the sitemap ([docs/SITE.md](../docs/SITE.md))
are not in the page shape yet, so the starters do not serve them.
