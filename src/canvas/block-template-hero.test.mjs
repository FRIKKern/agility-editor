// A Hero from + Block reads as the page's lead: its title the page's level-1 heading when it comes first (level 2
// below another heading, so the outline checks stay true, and then not drawn larger), its intro and action larger on
// the canvas and /live from one style, Email's proportionate version, and Terminal's level-1 rule.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { auditUniversalA11y } from '../core/a11y-audit.js';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { LEAD_INTRO, LEAD_TITLE } from '../ops/mail-lead.js';
import { renderMailHtml, validateMailHtml } from '../ops/mail-render.js';
import { transformWebToMail } from '../ops/mail-transform.js';
import { renderTuiFrame } from '../ops/tui-render.js';
import { buildAction } from './action.js';
import { buildHeading, buildProse, proseHtml } from './prose.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {import('../model/types.js').Block[]} blocks */
function state(blocks = []) {
  const section = createM1Page();
  section.blocks = blocks;
  for (const frame of Object.values(section.layout.frames)) {
    frame.places = Object.fromEntries(blocks.map(({ id }, row) => [id, { area: [row + 1, 1, row + 2, 5] }]));
  }
  return { section, doc: {}, schema: { type: 'page', fields: [] } };
}
const hero = (before) => instantiateTemplate('hero', state(before)).state.section.blocks.slice(before?.length ?? 0);
/** A part's style as the canvas draws it. @param {import('../model/types.js').Block} block */
const leadStyle = (block) => {
  const { document } = new JSDOM('').window;
  const node = block.type === 'heading' ? buildHeading(document, block, '')
    : block.type === 'action' ? buildAction(document, block, '') : buildProse(document, block, '');
  return node.getAttribute('style') ?? '';
};
const outline = (blocks) => auditUniversalA11y({ blocks }).issues.map(({ code, blockId }) => [code, blockId]);

test('a Hero on a page with no heading leads it: a level-1 title, and every part in the lead tone', () => {
  const [title, intro, action] = hero();
  assert.deepEqual([title.type, title.level, intro.type, action.type], ['heading', 1, 'paragraph', 'action']);
  assert.deepEqual([title, intro, action].map(({ tone }) => tone), ['lead', 'lead', 'lead']);
  assert.deepEqual(outline([title, intro, action]), []);
});

test('a Hero below another heading takes level 2, and the outline checks stay true about it', () => {
  const above = { id: 'above', type: 'heading', heading: 'About us', level: 1 };
  const [title, ...rest] = hero([above]);
  assert.equal(title.level, 2);
  assert.deepEqual(outline([above, title, ...rest]), []);
  // A second Hero is no second level-1 heading.
  const first = hero();
  const second = instantiateTemplate('hero', state(first)).state.section.blocks.slice(3);
  assert.equal(second[0].level, 2);
  assert.deepEqual(outline([...first, ...second]), []);
  // A Hero below a level-2 heading is still level 2: a peer, not a skip. Forced back to 1, the warning shows.
  const peer = { id: 'peer', type: 'heading', heading: 'Section', level: 2 };
  const [under] = hero([peer]);
  assert.equal(under.level, 2);
  assert.deepEqual(outline([peer, { ...under, level: 1 }]), [['misplaced-h1', under.id]]);
});

test('below another heading a Hero title keeps its level size on Web and Email: the page lead takes h1', () => {
  const above = { id: 'above', type: 'heading', heading: 'Welcome', level: 1 };
  const [title, intro, action] = hero([above]);
  const { document } = new JSDOM('').window;
  const heading = buildHeading(document, title, '');
  assert.equal(heading.localName, 'h2');
  // Its level's size; only at large text does it step down toward the body's on a narrow canvas (lead.js).
  assert.match(heading.getAttribute('style'), /clamp\(1\.36125rem, 15cqi, var\(--agility-type-h2,/);
  const size = 'clamp(1.5rem, 1.375rem + 0.625 * var(--agility-vw, 1vw), 1.875rem)';
  assert.ok(heading.getAttribute('style').includes(size));
  assert.match(heading.getAttribute('style'), /padding-block-start/);
  assert.match(leadStyle(intro), /font-size: 1\.25em/);
  assert.match(leadStyle(action), /font-size: 1\.125rem/);
  const mail = transformWebToMail(state([above, title, intro, action]).section);
  const html = renderMailHtml(mail.chunks.flatMap(({ nodes }) => nodes));
  assert.ok(html.includes('<h2 dir="auto">Introduce your page</h2>'), html);
  assert.ok(html.includes(`<p${LEAD_INTRO} dir="auto">`), html);
  assert.deepEqual(validateMailHtml(html, mail.ledger), { ok: true, findings: [] });
});

test('the canvas and /live draw a Hero from one style, with no colour value and no band', () => {
  const [title, intro, action] = hero();
  const { document } = new JSDOM('').window;
  const heading = buildHeading(document, title, '');
  assert.equal(heading.localName, 'h1');
  assert.match(leadStyle(title), /font-size: var\(--agility-type-h1,/);
  assert.equal(proseHtml(intro, { mark: 'data-block="i"', escape: String }),
    `<p data-block="i" dir="auto" style="${leadStyle(intro)}">${intro.text}</p>`);
  const button = buildAction(document, action, '');
  assert.equal(button.localName, 'a');
  assert.match(button.getAttribute('style'), /padding: calc\(/);
  // With no link (a bound link with no value yet) it is no button: larger words, no padding.
  const none = buildAction(document, { ...action, href: undefined, binding: { field: 'link', mode: 'link' } }, '');
  assert.equal(none.localName, 'span');
  assert.doesNotMatch(none.getAttribute('style'), /padding/);
  // The intro keeps the page's text colour: the proof holds body-size text to 7:1, which the muted token misses.
  assert.doesNotMatch(leadStyle(intro), /color/);
  for (const block of [title, intro, action]) {
    assert.doesNotMatch(leadStyle(block), /#[\da-f]{3}|rgb|hsl|background|border|image/i);
  }
  // Plain headings use the same tokens as Hero headings, including the default level.
  assert.match(leadStyle({ id: 'h', type: 'heading', heading: 'Plain', level: 1 }), /--agility-type-h1,/);
  assert.match(buildHeading(document, { id: 'h', type: 'heading', heading: 'Plain' }, '').getAttribute('style'),
    /--agility-type-h2,/);
});

test('Email draws a Hero larger in pixels with its filled button, and reads it back as valid mail', () => {
  const blocks = hero();
  const section = { ...state(blocks).section };
  const mail = transformWebToMail(section);
  const nodes = mail.chunks.flatMap(({ nodes }) => nodes);
  const html = renderMailHtml(nodes);
  assert.ok(html.includes(`<h1${LEAD_TITLE} dir="auto">Introduce your page</h1>`), html);
  assert.ok(html.includes(`<p${LEAD_INTRO} dir="auto">Explain what readers will find here.</p>`), html);
  assert.match(html, /background-color: CanvasText;[^>]*>Name this link</);
  assert.deepEqual(validateMailHtml(html, mail.ledger), { ok: true, findings: [] });
  // The lead styles are read back only as whole attributes: an altered one is malformed.
  const altered = html.replace(LEAD_TITLE, LEAD_TITLE.replace('32px', '33px'));
  assert.equal(validateMailHtml(altered).ok, false);
});

test('Terminal underlines a Hero title as the level-1 heading it is, and its action as a button', () => {
  const [title, intro, action] = hero();
  const nodes = [title, intro, action].map((block) => ({ ...block, block }));
  const rows = renderTuiFrame(nodes, { cols: 60 }).split('\n').map((row) => row.slice(4, -2).trimEnd());
  const at = rows.indexOf('Introduce your page');
  assert.equal(rows[at + 1], '═'.repeat('Introduce your page'.length));
  assert.ok(rows.includes('[ Name this link ]'), rows.join('\n'));
});
