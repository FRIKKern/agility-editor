// A site page as a reader gets it on the dev server (/site/...): its header, its own sections and its footer, each
// drawn as /live draws its one section (dev-live-page.mjs), with grid rules scoped to that part. Blocks are drawn by
// the site renderer's blockHtml (src/canvas/page-render.js). The header and footer are the page's banner and
// contentinfo landmarks, outside its main.
import { columnLimit } from '../../src/canvas/narrow-page.js';
import { articleLook, sectionPadding, tokenVar } from '../../src/canvas/grid.js';
import { blockHtml } from '../../src/canvas/page-render.js';
import { uniqueAnchors } from '../../src/model/heading-anchor.js';
import { liveReaderBlock } from '../../src/model/reader-words.js';
import { assetDocument, escapeHtml } from './barkui-serve.mjs';
import { frameCss, LIVE_CSS, liveEmptySection } from './dev-live-page.mjs';
import { framesByText } from './live-page.mjs';

/** @typedef {import('../../src/model/site.js').PagePart} PagePart */
/** @typedef {import('../../src/model/bound-display.js').FieldTitles} FieldTitles */

const LANDMARK = { header: 'header', main: 'main', footer: 'footer' };
// LIVE_CSS styles /live's one main; a site page carries the same rules on its header and footer too.
const SITE_CSS = LIVE_CSS.replaceAll('main[data-live]', '[data-live]');

/** @param {PagePart} part @param {number} index @param {FieldTitles | undefined} fields
 * @param {ReadonlySet<string>} anchors */
function drawPart({ section }, index, fields, anchors) {
  const scope = `[data-part="${index}"].canvas`;
  const inArticle = articleLook(section);
  const content = section.blocks.map((block) => blockHtml(liveReaderBlock(block, fields), fields, anchors,
    section.pageUrl, section.id, inArticle));
  const padding = sectionPadding(section);
  const css = padding ? [`[data-part="${index}"] { padding-inline: ${padding}; }`] : [];
  if (!content.some(Boolean)) {
    return { html: liveEmptySection(section).replace('<section ', `<section data-part="${index}" `), css };
  }
  const id = escapeHtml(section.id);
  const article = inArticle ? ' data-article' : '';
  const blocks = content.map((html) => `<div data-slot="agility-block">${html}</div>`).join('\n');
  css.push(`${scope} { --agility-gap: ${tokenVar(section.layout.grid.gap, 'gap-m')}; }`);
  return {
    html: `<section data-section="${id}" data-slot="agility-canvas" data-part="${index}" `
      + `id="${id}" class="canvas"${article}>
${blocks}
</section>`,
    css, compact: frameCss(section, 'compact', scope), wide: frameCss(section, 'wide', scope),
    limit: columnLimit(section),
  };
}

/**
 * The page's HTML document. A heading's link target must be unique across every part and name no section.
 * @param {{ page: { title: string }, parts: PagePart[] }} answer @param {FieldTitles | undefined} fields
 * @param {string | null} frame `compact` or `wide` to force one, else by the page's text @param {string} links
 */
export function renderSitePage({ page, parts }, fields, frame, links) {
  const shown = parts.flatMap(({ section }) => section.blocks.map((block) => liveReaderBlock(block, fields)))
    .filter(Boolean);
  const sectionIds = new Set(parts.map(({ section }) => section.id));
  const anchors = new Set([...uniqueAnchors(shown, undefined)].filter((slug) => !sectionIds.has(slug)));
  const drawn = parts.map((part, index) => ({ slot: part.slot, ...drawPart(part, index, fields, anchors) }));
  const pick = (/** @type {'compact' | 'wide'} */ name) => drawn.map((part) => part[name]).filter(Boolean).join('\n');
  // A part with a column limit has its own queries; the rest share one pair.
  const byLimit = (/** @type {number} */ limit) => {
    const [compact, wide] = /** @type {const} */ (['compact', 'wide']).map((name) =>
      drawn.filter((part) => (part.limit ?? 0) === limit).map((part) => part[name]).filter(Boolean).join('\n'));
    return framesByText(compact, wide, limit);
  };
  const layout = frame === 'compact' || frame === 'wide' ? pick(frame)
    : [...new Set(drawn.map((part) => part.limit ?? 0))].map(byLimit).join('\n');
  const body = Object.entries(LANDMARK).map(([slot, tag]) => {
    const html = drawn.filter((part) => part.slot === slot).map((part) => part.html);
    return html.length ? `<${tag} data-live data-site-part="${slot}">\n${html.join('\n')}\n</${tag}>` : '';
  }).filter(Boolean).join('\n');
  const css = [SITE_CSS, ...drawn.flatMap((part) => part.css), layout].join('\n');
  return assetDocument(body, { css, links, title: page.title });
}
