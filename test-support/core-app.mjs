// An app that stores each step of the editor as Core does, under contract 0.2, and everything that is read of a page.
import { equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderLiveHtml } from '../scripts/lib/live-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { project } from '../src/chrome/tui-project.js';
import { planMailPreview } from '../src/core/mail-preview.js';
import { buildSurfaceExport } from '../src/core/surface-export.js';
import { createM1Page } from '../src/model/m1-page.js';
import { renderMailArticle } from '../src/ops/mail-render.js';
import { renderTuiFrame } from '../src/ops/tui-render.js';
import { view } from './held-saves.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** A page with that block in it, that Email can be made of. @param {Record<string, unknown>} block */
export function page(block, article = false) {
  const section = createM1Page();
  section.blocks = /** @type {any} */ (section.blocks.map((each) => each.id === 'p1' ? { id: 'p1', ...block }
    : each.id === 'a1' ? { ...each, href: 'https://a.example/x' }
      : each.id === 'img' ? { ...each, src: 'https://a.example/a.png' } : each));
  if (article) section.layout.article = true;
  return section;
}

const THEME = /** @type {any} */ ({ ink: [20, 20, 20], paper: [255, 255, 255] });
/** Email as the preview draws it, also of a page the export holds back, such as one with a picture nobody has
 * described. What the export does give must have the same words in it. @param {any} section */
function mail(section) {
  const { mail: { chunks, ledger, id, bands }, envelope } = planMailPreview(section, { doc: {},
    schema: { type: 'page', fields: [] } }).checkpoint;
  const { html } = renderMailArticle(chunks.flatMap(({ nodes }) => nodes), { expectedSpec: ledger, sectionId: id,
    bands, degradeAnchors: true });
  const { email } = buildSurfaceExport(section, { emailTheme: THEME });
  ok(email.html ? email.html.includes(html) : email.html === null);
  return envelope.preheader.html + html;
}

/** The author's page, /live, the site page, the page the judges measure (renderLiveHtml), Email and Terminal, as they
 * are drawn. One that can't be drawn is a fault, so that no test compares two missing ones. @param {any} section */
export function drawn(section) {
  const { document } = new JSDOM('<main></main>').window, canvas = document.querySelector('main');
  renderCanvas(canvas, section, 'wide', { selected: [], lifted: null });
  const site = renderPageShape({ id: 'x', draft: false, rev: '1', updatedAt: null, fields: [],
    sections: [structuredClone(section)], readingOrder: section.blocks.map((/** @type {any} */ block) => block.id) });
  equal(site.status, 200);
  const { panes, sectionId } = project(section, { cols: 80 }, undefined);
  const all = { canvas: canvas.outerHTML, live: renderLive({ section }, 'wide', ''), site: site.html,
    judged: renderLiveHtml(section), email: mail(section),
    terminal: renderTuiFrame(panes, { cols: 80, sectionId, fields: [] }) };
  for (const [where, one] of Object.entries(all)) ok(one, where);
  return /** @type {Record<keyof typeof all, string>} */ (all);
}

/** A type's own name, that stands in where nobody has written. */
const STAND_IN = /^(?:▎ )?(?:Heading|Paragraph|Quote|Action)$/;
/** All that is read there. @param {any} section @returns {Record<string, string[]>} */
export function shown(section) {
  const { terminal, ...pages } = drawn(section);
  const read = (/** @type {string} */ html) => {
    const { body } = new JSDOM(html).window.document;
    for (const other of body.querySelectorAll('[aria-hidden=true], [data-resize]')) other.remove();
    return [...body.querySelectorAll('*')].flatMap((node) => ['aria-label', 'alt', 'href']
      .map((name) => node.getAttribute(name)).concat(node.children.length ? null : node.textContent));
  };
  const all = { terminal: terminal.split('\n').map((row) => row.replace(/[│┃┌┐└┘┏┓┗┛─━]/gu, '')),
    ...Object.fromEntries(Object.entries(pages).map(([where, html]) => [where, read(html)])) };
  // Email fills its first line up with blanks that nobody sees.
  const BLANK = /[\s\u034f\u200b-\u200d\u00ad\ufeff]+/g;
  return Object.fromEntries(Object.entries(all).map(([where, words]) => [where,
    words.map((/** @type {any} */ word) => word?.replace(BLANK, ' ').trim())
      .filter((/** @type {any} */ word) => word && !STAND_IN.test(word)).sort()]));
}

/** The editor on `section`, in an app that stores each step as Core does.
 * @param {any} section @param {string} [contract] */
export function app(section, contract = '0.2') {
  const el = /** @type {any} */ (view.document.createElement('bp-agility')), errors = /** @type {any[]} */ ([]);
  el.setAttribute('contract', contract);
  el.addEventListener('bp-agility:error', (/** @type {any} */ { detail }) => errors.push(detail));
  view.document.body.replaceChildren(el);
  el.section = section;
  const host = { page: structuredClone(section), sent: /** @type {any[]} */ ([]) };
  el.accept = async (/** @type {any[]} */ ops) => {
    for (const op of JSON.parse(JSON.stringify(ops))) {
      host.sent.push(op.patch);
      host.page.blocks = host.page.blocks.map((/** @type {any} */ block) => block.id === op.id
        ? { ...block, ...op.patch } : block);
    }
    return { rev: String(host.sent.length), field_revs: {} };
  };
  return { el, errors, host };
}
