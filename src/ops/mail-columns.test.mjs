import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { analyzeMailCompatibility } from './mail-compat.js';
import { MAIL_BAND_PX } from './mail-columns.js';
import { CALLOUT_GAP } from './mail-callout-gap.js';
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
  assert.deepEqual(ir.bands, [{ columns: [['p1'], ['img']], widths: [276, 220] }]);
  assert.deepEqual(ir.ledger.losses, [], 'no placement is lost, so the preview lists no stack difference');
  const band = /<tr><td data-columns="2">(.*?)<\/td><\/tr><tr><td data-block-id="a1">/.exec(html)?.[1] ?? '';
  // Centred: a 40 px inset each side of the 600 px body, and Outlook's ghost table centred the same way.
  assert.ok(band.startsWith('<div style="max-width: 520px; margin: 0 auto;"><!--[if mso]><table role="presentation"'
    + ' cellpadding="0" cellspacing="0" border="0" width="520" align="center"><tr><![endif]-->'));
  const columns = [...band.matchAll(/<td width="(\d+)" valign="top">.*?<div style="([^"]+)">(.*?)<\/div>/g)];
  assert.deepEqual(columns.map(([, width]) => Number(width)), [276, 220]);
  // The gutter is padding inside the first column, so a stacked column is never wider than the screen.
  assert.deepEqual(columns.map(([, , style]) => style), [
    'display: inline-block; width: 100%; max-width: 300px; vertical-align: top; box-sizing: border-box;'
      + ' padding-right: 24px;',
    'display: inline-block; width: 100%; max-width: 220px; vertical-align: top;',
  ]);
  assert.match(columns[0][3], /data-block-id="p1"><p dir="auto">Start with a shape/);
  assert.match(columns[1][3], /data-block-id="img"><p style="font-style: italic;" dir="auto">Image: A triangle/);
  assert.match(band, /<!--\[if mso\]><\/td><td width="24"><\/td><!\[endif\]-->/, 'Outlook keeps the gutter');
  assert.deepEqual(validateMailHtml(html, ir.ledger), { ok: true, findings: [] });
  assert.deepEqual(verifyMailIntegrity(createM1Page(), ir), { ok: true, findings: [] });
});

test('a Metric strip is three equal shares to the nearest pixel, and a compatible message', () => {
  const { ir, html } = mail(metricStrip());
  assert.equal(ir.columns, 3);
  assert.deepEqual(ir.bands.at(-1).widths, [157, 158, 157]);
  assert.match(html, /<td data-columns="3">/);
  assert.deepEqual(compat(html), []);
});

test('the validator reads columns only as the renderer writes them', () => {
  const { ir, html } = mail(createM1Page());
  const finding = { code: 'mail-markup', path: 'html', message: 'expected a Tier-1 mail table' };
  const malformed = { ok: false, findings: [finding] };
  const broken = {
    'widths short of the band':
      html.replace('max-width: 220px', 'max-width: 219px').replace('width="220"', 'width="219"'),
    'a ghost and its div disagree': html.replace('max-width: 220px', 'max-width: 221px'),
    'a column under 120 px': html.replace('width="276"', 'width="377"').replace('max-width: 300px', 'max-width: 401px')
      .replace('width="220"', 'width="119"').replace('max-width: 220px', 'max-width: 119px'),
    'one column': html.replace('data-columns="2"', 'data-columns="1"'),
    'a column without blocks': html.replace(/(<tbody>)<tr><td data-block-id="img">.*?<\/td><\/tr>/, '$1'),
    'a band left open': html.replace('<!--[if mso]></tr></table><![endif]--></div></td></tr>', ''),
    'the last column with a gutter': html.replace('220px; vertical-align: top;', '220px; vertical-align: top;'
      + ' box-sizing: border-box; padding-right: 24px;'),
    'an uncentred band': html.replace(' margin: 0 auto;', ''),
    'a stray script in the ghost table': html.replace('<td width="24"></td>', '<td width="24"><script></script></td>'),
  };
  for (const [name, bad] of Object.entries(broken)) {
    assert.notEqual(bad, html, name);
    assert.deepEqual(validateMailHtml(bad, ir.ledger), malformed, name);
  }
  assert.equal(MAIL_BAND_PX, 520, 'the band is the 600 px body less a 40 px inset each side');
});

test('compatibility accepts the band as written and refuses each looser ghost or column', () => {
  const { html } = mail(createM1Page());
  assert.deepEqual(compat(html), []);
  const ghost = '<!--[if mso]><td width="276" valign="top"><![endif]-->';
  const cell = '<td data-columns="2">';
  const band = html.split(cell)[1].split('</td></tr><tr><td data-block-id="a1">')[0];
  assert.ok(band.startsWith('<div') && band.endsWith('</div>'));
  const looser = {
    'band in a column cell': html.replace('<td data-block-id="p1">', `<td data-block-id="p1">${band}`),
    'band under a paragraph': html.replace(band, `<p>${band}</p>`),
    'band in a list item': html.replace(band, `<ul><li>${band}</li></ul>`),
    'band beside other content in the cell': html.replace(band, `<p>Note</p>${band}`),
    'a block div': html.replace(/display: inline-block; /g, ''),
    'inline-block named but not the display': html.replace('display: inline-block; width: 100%; max-width: 300px',
      'display: block; font-family: inline-block; width: 100%; max-width: 300px'),
    'a picture in the ghost table': html.replace('<td width="24"></td>', '<td width="24"><img src="x"></td>'),
    'a ghost background':
      html.replace('<td width="24"></td>', '<td width="24" background="https://x.test/a.png"></td>'),
    'a ghost far wider than the band': html.replace('<td width="276" valign', '<td width="5000" valign'),
    'a ghost style':
      html.replace(ghost, ghost.replace('valign="top"', 'valign="top" style="width:9000px;mso-hide:all"')),
    'ghost widths short of the band': html.replace(ghost, ghost.replace('276', '275')),
    'an unbalanced ghost close':
      html.replace('<!--[if mso]></tr></table>', '<!--[if mso]></td><![endif]--><!--[if mso]></tr></table>'),
    'ghosts outside the centred band': html.replace(' style="max-width: 520px; margin: 0 auto;"', ''),
    'a column wider than the body': html.replace('max-width: 300px', 'max-width: 700px'),
  };
  for (const [name, bad] of Object.entries(looser)) {
    assert.notEqual(bad, html, name);
    assert.deepEqual(compat(bad), ['mail-safe-stack'], name);
  }
});

test('callouts are spaced only within one stack, so columns stay level', () => {
  const nodes = ['c1', 'c2', 'c3', 'c4'].map((id) => ({ id, type: 'callout', content: { text: `Note ${id}` } }));
  const spec = { entries: nodes.map(({ id }) => ({ id, sourceType: 'callout', boundFieldRefs: [] })) };
  const bands = [{ columns: [['c1'], ['c2']], widths: [248, 248] }];
  const html = renderMailHtml(nodes, { expectedSpec: spec, bands });
  const gap = html.indexOf(CALLOUT_GAP);
  assert.ok(gap > html.indexOf('data-block-id="c3"') && gap < html.indexOf('data-block-id="c4"'), 'c3 to c4 only');
  assert.equal(html.lastIndexOf(CALLOUT_GAP), gap);
  const second = html.indexOf('<!--[if mso]><td width="248"', html.indexOf('data-block-id="c1"'));
  const smuggled = {
    'before a column': html.slice(0, second) + CALLOUT_GAP + html.slice(second),
    'at the top of a column': html.replace('<tbody><tr><td data-block-id="c2"',
      `<tbody>${CALLOUT_GAP}<tr><td data-block-id="c2"`),
    'after the band': html.replace('<tr><td data-block-id="c3"', `${CALLOUT_GAP}<tr><td data-block-id="c3"`),
  };
  for (const [name, bad] of Object.entries(smuggled)) {
    assert.notEqual(bad, html, name);
    assert.equal(validateMailHtml(bad, spec).ok, false, name);
  }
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
