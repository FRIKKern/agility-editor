// The Astro starter's one seam to Agility: settings from the environment, one page per id, drawn by the editor's
// renderer from the documented page shape (docs/PAGE-SHAPE.md). Never throws; the route decides what a refusal is.
import { loadPage, refusalMessage } from '../../../../src/canvas/page-render.js';
import { pageIds, siteConfig } from '../../../../src/core/page-fetch.js';

/** The ids `astro build` draws, as getStaticPaths entries. */
export const staticPaths = (env = process.env) => pageIds(env).map((id) => ({ params: { id } }));

/** One page for the `[id]` route, with the line to raise when it is refused. */
export async function astroPage(id, { env = process.env, fetch } = {}) {
  const page = await loadPage(siteConfig(env), id, fetch ? { fetch } : {});
  return page.status === 200 || page.status === 404 ? page : { ...page, message: refusalMessage(page) };
}
