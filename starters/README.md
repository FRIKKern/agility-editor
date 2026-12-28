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

Next hands its route the same decoded segments for `/C%2B%2B` and `/C++`, or for `/a/` and `/a`. The starter first
asks for the path those segments spell (`/C++`, `/a`). Only a missing page or path lets it try other pages with
the same decoded segments. It skips redirects at those other paths. Write the redirect from the plain address.
If even one page found this way is broken or a fetch fails, the whole Next build can fail.

If no path matches, the starter returns a 404. When a site or page breaks its type, the build or the
request fails with its findings. So does a site `AGILITY_SITE_ID` names that Barkpark cannot give: missing (404),
broken (422), settings that cannot make a query or a `drafts.` id outside a preview (500), or Barkpark down (502).
Next serves every path from one route handler, so each answer keeps its exact status and headers; Astro's page
returns redirects and 404s as responses, and its sitemap is an endpoint.

Astro 7.2.8 decodes paths repeatedly. Both `/a%20b` and `/a%2520b` can reach the route as `a b`. The starter keeps
the site's answer, including the sitemap. Only when the lookup returns 404 and the site has no entry at the
requested path does it compare fully decoded paths. A single matching page can then open, even for another
spelling of its address. A broken page or failed fetch can now stop the whole build. If Barkpark has no such page,
the starter keeps the 404.

A redirect cannot supply that fallback. Multiple matches, including hidden drafts and redirects, leave the
original 404 in place. This is what happens with the two paths above on the same site. If `/a(b)` already
serves a page, it still answers for `/a%28b%29` too. See row 133 in [FAULTS.md](../docs/FAULTS.md) for static
build limits. The build check below covers `/a%20b` without its double and does not serve the built site.

## Card colours

Both starters inline the same [neutral BarkUI colours](barkui.mjs) before the page rules. The page follows the
reader's light or dark setting without an asset server. After updating BarkUI, run `node scripts/starter-tokens.mjs`
from the repository root. The build checks resolve tokens in the emitted HTML and require at least 7:1 text contrast
on callouts and metric cards in both schemes.

## Built with their frameworks

[`scripts/m4-starters-build.mjs`](../scripts/m4-starters-build.mjs), the `M4.3 starter builds` CI job on every pull
request and `main` push, installs each starter from its lockfile and runs `next build` and `astro build` against a
stand-in Barkpark on `127.0.0.1` that answers `SITE_QUERY` and `PAGE_QUERY` over synthetic documents:

| Build | Checked |
|---|---|
| `next build` | `/` and `/about` prerendered as header, page, footer in that order; `/home` `301` to `/` and `/about-us` `308` to `/about` kept in the prerendered answers; `/launch` not built |
| `astro build` | the same pages, and `/a%20b`; `/sitemap.xml` with exactly these three; each redirect as a page that refreshes to its target |
| `astro build`, `AGILITY_PERSPECTIVE=drafts` | `/launch` drawn and marked a draft; every page `noindex`; a sitemap with no page |
| both, Barkpark refuses | no such site (`404`) or Barkpark down (`502`): the build exits non-zero with the refusal and writes no page |

```
npm --prefix starters/next ci && npm --prefix starters/astro ci && node scripts/m4-starters-build.mjs
```

## Not yet proven

No built starter is served: `next start` and a host are not run, so what Next answers at request time
(`/sitemap.xml`, a 404, a page again after `revalidate`) is tested only in Node (`test/website-starters.test.mjs`,
`test/site-render.test.mjs`, `test/starter-site-fetch.test.mjs`). Next's drafts preview is not built. Astro's
static build keeps a redirect's target, not its status: the status needs a server or the host's own redirects. Both
import the renderer from this repo's `src/` by relative path, so they build inside this repo until the renderer is
published as a package. Barkpark is a stand-in in every build, not a running one.
