// The Next starter's one seam to Agility: settings from the environment, one page per id, drawn by the editor's
// renderer from the documented page shape (docs/PAGE-SHAPE.md). Never throws; the route decides what a refusal is.
import { loadPage, refusalMessage } from '../../../src/canvas/page-render.js';
import { pageIds, siteConfig } from '../../../src/core/page-fetch.js';

/** The ids `next build` draws ahead, as App Router params. */
export const staticParams = (env = process.env) => pageIds(env).map((id) => ({ id }));

/** One page for the `[id]` route. */
export const nextPage = (id, { env = process.env, fetch } = {}) =>
  loadPage(siteConfig(env), id, fetch ? { fetch } : {});

/** Metadata for a drawn page: its title, and no indexing for a draft. Nothing for a page that was not drawn. */
export function nextMetadata(page) {
  if (page.status !== 200) return {};
  return page.draft ? { title: page.title, robots: { index: false } } : { title: page.title };
}

export { refusalMessage };
