import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { analyzeMailCompatibility } from './mail-compat.js';
import { MAIL_BAND_PX } from './mail-columns.js';
import { renderMailHtml, validateMailHtml } from './mail-render.js';
import { transformWebToMail, verifyMailIntegrity } from './mail-transform.js';

const STACK = 'Web placement becomes a single-column stack.';

/** @param {any} section */
function mail(section) {
  const ir = transformWebToMail(section);
  const nodes = ir.chunks.flatMap(({ nodes }) => nodes);
  return { ir, html: renderMailHtml(nodes, { expectedSpec: ir.ledger, sectionId: ir.id, bands: ir.bands }) };
}

/** A message as the export sends it: the stack in Outlook's fixed wrapper. Its dark-mode tokens are another test's. */
const message = (html) => '<!doctype html><html><head></head><body>' +
  `<!--[if mso]><table role="presentation" width="600"><tr><td><![endif]-->${html}` +
  '<!--[if mso]></td></tr></table><![endif]--></body></html>';
/** @param {string} html */
const compat = (html) => analyzeMailCompatibility(message(html)).findings.map(({ code }) => code)
  .filter((code) => code !== 'apple-mail-dark-tokens');

/** The starting page with a Metric strip under it: three blocks in one Web row. */
function metricStrip() {
  const page = createM1Page();
  for (const [index, id] of ['m1', 'm2', 'm3'].entries()) {
    page.blocks.push({ type: 'paragraph', id, text: `Metric ${index + 1}` });
    page.layout.frames.wide.places[id] = { area: [10, 1 + 7 * index, 13, 8 + 7 * index] };
    page.layout.frames.compact.places[id] = { area: [14 + 3 * index, 1, 17 + 3 * index, 9] };
  }
  return page;
}

test('the starting page keeps its text and figure side by side as two top-aligned columns', () => {
  const { ir, html } = mail(createM1Page());
  assert.equal(ir.columns, 2);
  assert.deepEqual(ir.bands, [{ columns: [['p1'], ['img']], widths: [293, 235] }]);
  assert.deepEqual(ir.ledger.losses, [], 'no placement is lost, so the preview lists no stack difference');
  const band = /<tr><td data-columns="2">(.*?)<\/td><\/tr><tr><td data-block-id="a1">/.exec(html)?.[1] ?? '';
  assert.match(band, /^<!--\[if mso\]><table role="presentation" [^>]*width="552"><tr><!\[endif\]-->/);
  const columns = [...band.matchAll(/<td width="(\d+)" valign="top">.*?<div style="([^"]+)">(.*?)<\/div>/g)];
  assert.deepEqual(columns.map(([, width]) => Number(width)), [293, 235]);
  assert.deepEqual(columns.map(([, , style]) => style), [
    'display: inline-block; width: 100%; max-width: 293px; vertical-align: top; margin-right: 24px;',
    'display: inline-block; width: 100%; max-width: 235px; vertical-align: top;',
  ]);
  assert.match(columns[0][3], /data-block-id="p1"><p>Start with a shape/);
  assert.match(columns[1][3], /data-block-id="img"><p style="font-style: italic;">Image: A triangle/);
  assert.match(band, /<!--\[if mso\]><\/td><td width="24"><\/td><!\[endif\]-->/, 'Outlook keeps the gutter');
  assert.deepEqual(validateMailHtml(html, ir.ledger), { ok: true, findings: [] });
  assert.deepEqual(verifyMailIntegrity(createM1Page(), ir), { ok: true, findings: [] });
});

test('a Metric strip is three equal columns, and a compatible message', () => {
  const { ir, html } = mail(metricStrip());
  assert.equal(ir.columns, 3);
  assert.deepEqual(ir.bands.at(-1).widths, [168, 168, 168]);
  assert.match(html, /<td data-columns="3">/);
  assert.deepEqual(compat(html), []);
});

test('the validator reads columns only as the renderer writes them', () => {
  const { ir, html } = mail(createM1Page());
  const finding = { code: 'mail-markup', path: 'html', message: 'expected a Tier-1 mail table' };
  const malformed = { ok: false, findings: [finding] };
  const broken = {
    'widths short of the band':
      html.replace('max-width: 235px', 'max-width: 234px').replace('width="235"', 'width="234"'),
    'a ghost and its div disagree': html.replace('max-width: 235px', 'max-width: 236px'),
    'one column': html.replace('data-columns="2"', 'data-columns="1"'),
    'a column without blocks': html.replace(/(<tbody>)<tr><td data-block-id="img">.*?<\/td><\/tr>/, '$1'),
    'a band left open': html.replace('<!--[if mso]></tr></table><![endif]--></td></tr>', ''),
    'the last column with a gutter': html.replace('235px; vertical-align: top;', '235px; vertical-align: top;'
      + ' margin-right: 24px;'),
    'a stray script in the ghost table': html.replace('<td width="24"></td>', '<td width="24"><script></script></td>'),
  };
  for (const [name, bad] of Object.entries(broken)) {
    assert.notEqual(bad, html, name);
    assert.deepEqual(validateMailHtml(bad, ir.ledger), malformed, name);
  }
  assert.equal(MAIL_BAND_PX, 552, 'the band is the 600 px body less a 24 px inset each side');
});

test('compatibility accepts the column row and nothing looser', () => {
  const { html } = mail(createM1Page());
  assert.deepEqual(compat(html), []);
  const stack = compat;
  assert.deepEqual(stack(html.replace(/display: inline-block; /g, '')), ['mail-safe-stack'], 'a block div');
  assert.deepEqual(stack(html.replace('<td width="24"></td>', '<td width="24"><img src="x"></td>')),
    ['mail-safe-stack'], 'ghost markup is tables, rows and cells only');
  assert.deepEqual(stack(html.replace(' data-columns="2"', '')), ['mail-safe-stack'], 'comments only in a column row');
  assert.deepEqual(stack(html.replace('max-width: 293px', 'max-width: 700px')), ['mail-safe-stack']);
});

test('blocks the email cannot keep side by side still stack and report the loss', () => {
  const page = createM1Page();
  page.blocks[1].intent = { readingGroup: 'pair' };
  page.blocks[2].intent = { readingGroup: 'pair', priority: 1 };
  const reordered = mail(page);
  assert.deepEqual(reordered.ir.bands, [], 'a priority that reads the figure first breaks the column order');
  assert.deepEqual(reordered.ir.ledger.losses, [{ path: 'layout', reason: STACK, blockId: 'p1' }]);
  assert.doesNotMatch(reordered.html, /data-columns/);

  const grouped = createM1Page();
  for (const id of ['h1', 'img']) grouped.blocks.find((block) => block.id === id).intent = { readingGroup: 'g',
    keepTogether: true };
  assert.deepEqual(mail(grouped).ir.bands, [], 'a keep-together group reaching outside the band');

  const narrow = createM1Page();
  narrow.layout.frames.wide.places.img.area = [4, 13, 8, 15];
  narrow.layout.frames.wide.places.p1.area = [4, 1, 7, 13];
  assert.deepEqual(mail(narrow).ir.bands, [], 'a column under 120 px');
  assert.deepEqual(mail(narrow).ir.ledger.losses.map(({ blockId }) => blockId), ['p1']);
});

test('the integrity check notices changed bands', () => {
  const { ir } = mail(createM1Page());
  const changed = { ...ir, bands: [], columns: 1 };
  assert.deepEqual(verifyMailIntegrity(createM1Page(), changed).findings.map(({ path }) => path),
    ['columns', 'bands']);
});
