// A site page drawn from PAGE_QUERY's answer: every golden page drawn or refused by its findings, reading order and
// focal crops kept per frame, the same block markup /live and /site draw (one copy of it, in page-render.js), and
// nothing a page stores escaping into markup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGE_QUERY, pageShapeFindings } from '../src/core/page-shape.js';
import { createM1Page } from '../src/model/m1-page.js';
import { liveReaderBlock } from '../src/model/reader-words.js';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { runQuery } from '../scripts/lib/dev-query.mjs';
import { renderSitePage as renderDevSite } from '../scripts/lib/site-live.mjs';
import { resolvePlaces } from '../src/canvas/frames.js';
import { refusalMessage, renderPageShape } from '../src/canvas/page-render.js';

const STAMP = '2026-12-01T10:00:00.000Z';
const stored = (sections, extra = {}) => ({ _id: 'home', _type: 'page', _rev: 'r1', _updatedAt: STAMP, sections,
  fields: [], ...extra });
const answer = (sections, extra) => runQuery([stored(sections, extra)], PAGE_QUERY, { id: 'home' });
const drawnOrder = (html) => [...html.matchAll(/ data-block="([^"]*)"/g)].map((m) => m[1]);
const blockMarkup = (html) => [...html.matchAll(/<div data-slot="agility-block">(.*)<\/div>$/gm)].map((m) => m[1]);
/** The grid rules inside one at-rule block of the stylesheet, by its opening line. */
const ruleBlock = (css, opening) => css.split(`${opening} {\n`)[1].split('\n}')[0];
const areas = (rules) => Object.fromEntries([...rules.matchAll(/:nth-child\((\d+)\)\{grid-area:([\d/]+);/g)]
  .map(([, n, area]) => [n, area.split('/').map(Number)]));

/** Every page state the goldens hold, as a stored page document. */
function goldenPages() {
  const root = new URL('../goldens/', import.meta.url);
  return readdirSync(root).flatMap((dir) => readdirSync(new URL(`${dir}/`, root)).flatMap((file) => {
    const golden = JSON.parse(readFileSync(new URL(`${dir}/${file}`, root), 'utf8'));
    return ['before', 'after'].filter((k) => golden[k]).map((k) => ({ name: `${dir}/${file} ${k}`,
      doc: stored(golden[k].blocks) }));
  }));
}

test('every golden page is drawn in reading order, or refused with exactly its findings', async () => {
  const pages = goldenPages();
  let drawn = 0, refused = 0, textNodes = 0;
  for (const { name, doc } of pages) {
    const page = await runQuery([doc], PAGE_QUERY, { id: 'home' });
    const findings = pageShapeFindings(page);
    const result = renderPageShape(page);
    if (findings.length) {
      refused++;
      assert.deepEqual(result, { status: 422, findings }, name);
      continue;
    }
    drawn++;
    assert.equal(result.status, 200, name);
    // Readers miss no golden block (as /live misses none), so every block is drawn, in reading order.
    const blocks = page.sections.flatMap((section) => section.blocks);
    const seen = blocks.filter((block) => liveReaderBlock(block, page.fields)).map(({ id }) => id);
    assert.deepEqual(seen, blocks.map(({ id }) => id), `${name}: no block is missed`);
    // Paragraphs of portable-doc text nodes ({ type: 'text', value }) draw their words in their own cell.
    for (const block of blocks.filter((b) => b.type === 'paragraph' && Array.isArray(b.content))) {
      textNodes++;
      const words = block.content.map((node) => node.value).join('');
      const cell = new RegExp(`<p data-block="${block.id}" dir="auto"[^>]*>([^<]*)</p>`).exec(result.html);
      assert.equal(cell?.[1], words, `${name}: ${block.id} draws its words`);
    }
    assert.deepEqual(drawnOrder(result.html), seen, `${name}: blocks in reading order`);
    assert.deepEqual(blocks.map(({ id }) => id), page.readingOrder);
    assert.equal(blockMarkup(result.html).length, blocks.length, `${name}: one grid cell per block`);
    for (const section of page.sections) assert.match(result.html, new RegExp(`data-section="${section.id}"`));
    assert.equal(result.css.includes('<'), false);
  }
  assert.ok(drawn >= 10 && refused >= 10, `drew ${drawn} and refused ${refused} of ${pages.length}: both are proven`);
  assert.ok(textNodes > 0, `drew ${textNodes} text-node paragraphs, so their words are proven`);
});

test('the M1 page draws its blocks exactly as /live does, titled by its h1', async () => {
  const section = createM1Page();
  const page = await answer([section]);
  const site = renderPageShape(page);
  assert.deepEqual([site.status, site.id, site.rev, site.draft, site.title], [200, 'home', 'r1', false, 'Welcome']);
  const live = blockMarkup(renderLive({ section, fields: [] }, undefined, []));
  assert.equal(live.length, 4);
  assert.deepEqual(blockMarkup(site.html), live);
  assert.deepEqual(drawnOrder(site.html), ['h1', 'p1', 'img', 'a1']);
  assert.deepEqual(site.readingOrder, page.readingOrder);
  assert.equal(JSON.stringify(renderPageShape(structuredClone(page))), JSON.stringify(site), 'same page, same bytes');
});

test('every block kind is drawn the same on a site page, /live and /site, titled the same', async () => {
  const section = createM1Page();
  section.blocks.push(
    { id: 'join', type: 'button', text: 'Sign up', href: '/join?plan=one&view=full' },
    { id: 'mail', type: 'link', label: 'Write us', href: 'mailto:someone@example.com' },
    { id: 'plain', type: 'button', text: 'No address' },
    { id: 'deep', type: 'heading', level: 9, heading: 'Deep <b>"\'&', anchor: 'deep' },
    { id: 'rule', type: 'divider' },
    { id: 'note', type: 'callout', title: 'Note', text: 'Careful' },
    { id: 'said', type: 'quote', text: 'Said', attribution: 'Someone' },
    { id: 'steps', type: 'list', items: ['one', { text: 'two' }] },
    { id: 'clip', type: 'video', title: 'A walk' },
    { id: 'signup', type: 'form', title: 'Join', fields: [{ id: 'email', type: 'email', label: 'Email' }] },
  );
  const page = await answer([section]);
  const site = renderPageShape(page);
  assert.equal(site.status, 200, refusalMessage(site));
  const liveDoc = renderLive({ section: page.sections[0], fields: page.fields }, undefined, []);
  const devDoc = renderDevSite({ page: { title: site.title }, parts: [{ slot: 'main', section: page.sections[0] }] },
    page.fields, null, '');
  const mine = blockMarkup(site.html);
  assert.equal(mine.length, section.blocks.length, 'one cell per block');
  assert.deepEqual(blockMarkup(liveDoc), mine, '/live draws the site page\'s block markup byte for byte');
  assert.deepEqual(blockMarkup(devDoc), mine, '/site draws the site page\'s block markup byte for byte');
  assert.match(liveDoc, new RegExp(`<title>${site.title}</title>`), 'the tab is named the same');
  // Every kind of markup the renderer has is in the comparison, so a kind drawn differently cannot slip past it.
  const drawn = mine.join('\n');
  for (const kind of [/^<h1 /m, /^<h6 [^>]* id="deep"/m, /^<p data-block="p1"/m, /^<hr /m, /^<figure><img /m,
    /^<a [^>]*agility-action/m, /^<a [^>]*agility-link[^>]* data-print=/m, /^<div data-block="note"/m,
    /^<blockquote data-block="said"/m, /^<ul data-block="steps"/m,
    /^<div data-block="signup" data-slot="agility-form"/m,
  ]) assert.match(drawn, kind);
  assert.ok(mine.includes(''), 'a block readers miss (the video) leaves its cell empty everywhere');
  assert.equal(drawn.includes('<b>'), false);
});

test('block markup has one copy: only page-render.js draws a block from its kinds', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const code = (dir) => readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.m?js$/.test(f.name) && !/\.test\.mjs$/.test(f.name))
    .filter((f) => !f.parentPath.includes('plant'))
    .map((f) => relative(root, join(f.parentPath, f.name)));
  const files = ['src', 'scripts', 'judge', 'feel'].flatMap(code);
  assert.ok(files.length > 100, `read ${files.length} files`);
  // A caller of the kinds' markup helpers (not their own definitions) is a block renderer.
  const CALL = /(?<!function )\b(?:proseHtml|formHtml|figureHtml)\(/;
  const renderers = files.filter((f) => CALL.test(readFileSync(join(root, f), 'utf8')));
  assert.deepEqual(renderers, ['src/canvas/page-render.js']);
});

test('a page of several sections matches the dev server\'s /site: blocks, heading targets, grid areas', async () => {
  const top = createM1Page();
  top.blocks[0].anchor = 'welcome';
  const bottom = createM1Page();
  bottom.id = 's2';
  bottom.blocks.reverse();
  const page = await answer([top, bottom]);
  const mine = renderPageShape(page);
  const dev = renderDevSite({ page: { title: 'Welcome' }, parts: page.sections.map((section) => ({ slot: 'main',
    section })) }, page.fields, null, '');
  assert.deepEqual(blockMarkup(mine.html), blockMarkup(dev));
  assert.equal(blockMarkup(mine.html).length, 8);
  const placed = (css, scope) => [...css.matchAll(new RegExp(`${scope}="(\\d+)"\\]\\S* > :nth-child\\((\\d+)\\)`
    + '\\{grid-area:([^;]+);', 'g'))].map(([, part, n, area]) => `${part}:${n}:${area}`).sort();
  assert.deepEqual(placed(mine.css, 'data-agility-at'), placed(dev, 'data-part'));
  assert.equal(placed(mine.css, 'data-agility-at').length, 32, '8 blocks in 2 frames, by container and by media');
});

test('wide and compact switch by text width; each frame keeps its own places and focal crop', async () => {
  const { css } = renderPageShape(await answer([createM1Page()]));
  const wide = ruleBlock(css, '@container agility-page (width >= 48em)');
  const compact = ruleBlock(css, '@container agility-page (48em > width)');
  assert.deepEqual(areas(wide), { 1: [1, 2, 4, 12], 2: [4, 2, 7, 12], 3: [4, 14, 8, 22], 4: [8, 2, 10, 8] });
  assert.deepEqual(areas(compact), { 1: [1, 1, 3, 9], 2: [3, 1, 6, 9], 3: [6, 1, 12, 9], 4: [12, 1, 14, 9] });
  assert.match(wide, /--agility-cols:24/);
  assert.match(compact, /--agility-cols:8/);
  const CROP = 'aspect-ratio: 2 / 1; object-fit: cover;';
  assert.ok(wide.includes(`:nth-child(3) > figure > img{${CROP} object-position: 50% 40%;}`));
  assert.match(compact, /:nth-child\(3\) > figure > img\{[^}]*object-position: 50% 50%;/);
  assert.equal(ruleBlock(css, '@media (min-width: 768px)'), wide, 'the 768 px fallback draws the same wide frame');
  assert.equal(ruleBlock(css, '@media not all and (min-width: 768px)'), compact);

  const one = renderPageShape(await answer([createM1Page()]), { frame: 'compact' }).css;
  assert.equal(one.includes('@container'), false, 'one frame asked for: drawn at every width');
  assert.match(one, /object-position: 50% 50%/);
});

test('an unpinned compact frame is derived from the wide one, as the editor derives it', async () => {
  const section = createM1Page();
  delete section.layout.frames.compact.pin;
  delete section.layout.frames.compact.places;
  const page = await answer([section]);
  assert.equal(Object.hasOwn(page.sections[0].layout.frames.compact, 'places'), false);
  const compact = areas(ruleBlock(renderPageShape(page).css, '@container agility-page (48em > width)'));
  const derived = resolvePlaces(page.sections[0], 'compact');
  assert.deepEqual(compact, Object.fromEntries(page.sections[0].blocks.map(({ id }, i) => [i + 1, derived[id].area])));
});

test('golden focal points stay on their own frame', async () => {
  const file = new URL('../goldens/place/04-focal-per-frame.json', import.meta.url);
  const golden = JSON.parse(readFileSync(file, 'utf8'));
  const page = await answer(golden.after.blocks);
  const { css } = renderPageShape(page);
  const { wide, compact } = page.sections[0].layout.frames;
  const at = page.sections[0].blocks.findIndex((b) => b.id === 'light-image') + 1;
  const crop = (frame) => {
    const f = frame.places['light-image'].focal;
    return f ? `object-position: ${f[0] * 100}% ${f[1] * 100}%;` : null;
  };
  for (const [opening, frame] of [['@container agility-page (width >= 48em)', wide],
    ['@container agility-page (48em > width)', compact]]) {
    const rules = ruleBlock(css, opening);
    const want = crop(frame);
    const image = `:nth-child(${at}) > figure > img`;
    if (want) assert.ok(rules.includes(`${image}{aspect-ratio: 2 / 1; object-fit: cover; ${want}`));
    else assert.equal(rules.includes(image), false);
  }
  assert.ok(crop(compact), 'the golden pins a compact focal point');
});

test('pages with several sections draw each in order, with one stylesheet scope each', async () => {
  const top = createM1Page();
  const bottom = createM1Page();
  bottom.id = 's2';
  bottom.blocks.reverse();
  bottom.blocks[3].level = 2;
  const page = await answer([top, bottom]);
  const site = renderPageShape(page);
  assert.deepEqual(drawnOrder(site.html), page.readingOrder);
  assert.deepEqual(page.readingOrder, ['h1', 'p1', 'img', 'a1', 'a1', 'img', 'p1', 'h1']);
  assert.match(site.css, /\[data-agility-at="1"\] > :nth-child\(4\)/);
  const ids = (html) => [...html.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(ids(site.html), ['s1', 's2']);
  top.blocks[0].anchor = 'welcome';
  const anchored = renderPageShape(await answer([top, bottom]));
  assert.deepEqual(ids(anchored.html), ['s1', 'welcome', 's2'], 'a target one heading uses is its id');
  bottom.blocks[3].anchor = 'welcome';
  const twice = renderPageShape(await answer([top, bottom]));
  assert.deepEqual(ids(twice.html), ['s1', 's2'], 'a target two sections\' headings use names neither');
  assert.equal(site.title, 'Welcome');
});

test('an empty page or section says so in readers\' words', async () => {
  const empty = renderPageShape(await answer([]));
  assert.equal(empty.status, 200);
  assert.match(empty.html, /This page has nothing to show yet\./);
  const blank = createM1Page();
  blank.blocks = [];
  blank.layout.frames.wide.places = {};
  blank.layout.frames.compact.places = {};
  blank.title = 'Coming soon';
  const one = renderPageShape(await answer([blank]));
  assert.match(one.html, /<h2 dir="auto">Coming soon<\/h2><p>This page has nothing to show yet\.<\/p>/);
  assert.equal(one.title, 'Coming soon');
});

function blankSection(id, title = '') {
  const section = createM1Page();
  for (const frame of Object.values(section.layout.frames)) frame.places = {};
  return { ...section, id, title, blocks: [] };
}

test('an empty section beside a full one keeps only its link target', async () => {
  const site = renderPageShape(await answer([createM1Page(), blankSection('later')]));
  assert.match(site.html, />Welcome<\/h1>/);
  assert.doesNotMatch(site.html, /This page has nothing to show yet\./);
  assert.ok(site.html.includes('<section data-section="later" id="later"></section>'));
});

test('an empty section before a full one keeps its title without the empty page message', async () => {
  const site = renderPageShape(await answer([blankSection('soon', 'Tea & cake'), createM1Page()]));
  assert.match(site.html, /id="soon" data-live-empty>.*<h2 dir="auto">Tea &amp; cake<\/h2><\/div><\/section>/);
  assert.equal(site.title, 'Welcome');
  assert.doesNotMatch(site.html, /This page has nothing to show yet\./);
});

test('two empty sections say the page is empty once, even with a full header', async () => {
  const blank = blankSection('first');
  blank.blocks.push({ id: 'hidden', type: 'video' });
  const page = await answer([createM1Page(), blank, blankSection('last')]);
  const site = renderPageShape(page, { slots: ['header', 'main', 'main'] });
  assert.equal(site.status, 200);
  assert.deepEqual(site.readingOrder, [...page.sections[0].blocks.map(b => b.id), 'hidden']);
  assert.equal(site.html.match(/This page has nothing to show yet\./g)?.length, 1);
  assert.match(site.html, /<main [^>]*>\n<section data-section="first" id="first" data-live-empty>/);
  assert.ok(site.html.includes('<section data-section="last" id="last"></section>'));
});

test('an empty header and footer never say the page is empty', async () => {
  const page = await answer([blankSection('top'), createM1Page(), blankSection('end', 'Contact')]);
  const site = renderPageShape(page, { slots: ['header', 'main', 'footer'] });
  assert.match(site.html, /<header [^>]*>\n<section data-section="top" id="top"/);
  assert.match(site.html, /<footer [^>]*>\n<section data-section="end" id="end".*>Contact<\/h2>/);
  assert.doesNotMatch(site.html, /This page has nothing to show yet\./);
});

for (const [name, block, words] of [
  ['code block', { type: 'code', code: '' }, { code: 'Summer timetable' }],
  ['text block', { type: 'text', text: '' }, { text: 'Summer timetable' }],
  ['text block of spaces', { type: 'text', text: ' \u200b' }, { text: 'Summer timetable' }],
  ['rich text block', { type: 'rich-text', content: '' }, { content: 'Summer timetable' }],
  ['column with an empty block', { type: 'columns', columns: [{ blocks: [{ id: 'c', type: 'code', code: '' }] }] },
    { columns: [{ blocks: [{ id: 'c', type: 'code', code: 'Summer timetable' }] }] }],
]) {
  test(`a ${name} without words shows nothing, so the page still says it is empty`, async () => {
    const first = blankSection('first');
    first.blocks.push({ id: 'b', ...block });
    const told = (html) => html.match(/This page has nothing to show yet\./g)?.length ?? 0;
    const draw = async (...sections) => told(renderPageShape(await answer(sections)).html);
    assert.equal(await draw(first, blankSection('last')), 1);
    assert.equal(await draw(blankSection('last'), first), 1);
    assert.equal(await draw(first), 1);
    first.blocks[0] = { id: 'b', ...block, ...words };
    assert.equal(await draw(first, blankSection('last')), 0);
    first.blocks[0] = { id: 'b', ...block };
    first.blocks.push({ id: 'line', type: 'divider' });
    assert.equal(await draw(first, blankSection('last')), 0, 'a line is something to see');
  });
}

test('nothing a page stores escapes into markup or the stylesheet', async () => {
  const section = createM1Page();
  const hostile = '"><script>alert(1)</script><style>';
  section.id = `s${hostile}`;
  section.title = hostile;
  section.blocks[0].heading = `<img src=x onerror=alert(1)>${hostile}`;
  section.blocks[1].text = `</style></main>${hostile}`;
  section.blocks[2].src = 'javascript:alert(1)';
  section.blocks[2].caption = '</figcaption><script>alert(2)</script>';
  section.blocks[3].href = 'https://example.com/"><script>alert(3)</script>';
  section.blocks[3].text = hostile;
  section.blocks[3].id = `a"1`;
  section.layout.frames.wide.places[`a"1`] = section.layout.frames.wide.places.a1;
  section.layout.frames.compact.places[`a"1`] = section.layout.frames.compact.places.a1;
  delete section.layout.frames.wide.places.a1;
  delete section.layout.frames.compact.places.a1;
  const page = await answer([section]);
  const site = renderPageShape(page);
  if (site.status === 422) return assert.fail(refusalMessage(site));
  assert.equal(site.status, 200);
  for (const raw of ['<script', '<img src=x', 'javascript:', '</style>']) {
    assert.equal(site.html.includes(raw), false, `markup holds ${raw}`);
  }
  assert.doesNotMatch(site.html, /<[a-z][^>]*\son[a-z]+=/i, 'no tag gains an event handler');
  assert.match(site.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(site.html, /data-block="a&quot;1"[^>]* href="https:\/\/example\.com\/&quot;&gt;&lt;script&gt;/);
  const scripted = structuredClone(page);
  scripted.sections[0].blocks[3].href = 'javascript:alert(3)';
  const dropped = renderPageShape(scripted);
  assert.deepEqual(blockMarkup(dropped.html).at(-1), '', 'a script link is not drawn: its cell stays empty');
  assert.equal(dropped.html.includes('javascript:'), false);
  assert.equal(site.css.includes('<'), false, 'no stylesheet can close its style element');
  assert.equal(site.css.includes('script'), false, 'nothing stored reaches the stylesheet');
  const styled = structuredClone(page);
  styled.sections[0].layout.grid.gap = 'x;}</style><script>';
  assert.deepEqual(renderPageShape(styled).findings.map(({ code }) => code), ['grid-token'], 'a grid value is refused');
});

test('a value that breaks the shape is refused with findings, never drawn and never thrown', async () => {
  assert.deepEqual(renderPageShape(null), { status: 404, findings: [] });
  const good = await answer([createM1Page()]);
  const broken = structuredClone(good);
  broken.readingOrder.reverse();
  assert.deepEqual(renderPageShape(broken), { status: 422, findings: pageShapeFindings(broken) });
  let ran = false;
  const trap = { ...good };
  Object.defineProperty(trap, 'rev', { enumerable: true, get() { ran = true; return 'r1'; } });
  const got = renderPageShape(trap);
  assert.deepEqual([got.status, got.findings[0].code, ran], [422, 'data', false]);
  for (const value of [undefined, 5, 'home', [], {}, { ...good, sections: [null] }, new Proxy({}, {
    ownKeys() { throw new Error('trap'); },
  })]) {
    const result = renderPageShape(value);
    assert.equal(result.status, 422);
    assert.ok(result.findings.length > 0);
    assert.equal(Object.hasOwn(result, 'html'), false);
  }
  assert.equal(refusalMessage(renderPageShape(broken)),
    'Agility page not drawn (422): readingOrder: readingOrder is every block id in section and block order.');
  assert.equal(refusalMessage({ status: 404, findings: [] }), 'Agility page not drawn (404).');
});
