// A Hero from + Block reads as the page's lead on Web (the canvas and /live alike), Email and Terminal, light and dark,
// at 390 and 1280: a level-1 title drawn larger, a larger intro, a larger primary button. Check page keeps the 1px
// parity proof clean. With no link, the canvas flags the action and readers miss it. Below another heading its
// title is level 2 at its own size, and the proof is clean. The /live button shows the focus ring.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { createM1Page } from '../src/model/m1-page.js';
import { mailCopyIn } from '../test-support/mail-frame.mjs';
import { BACKDROP, contrast, lookTab, query, until } from '../test-support/look-tab.mjs';
import { prove } from './dev.mjs';
import { findChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_HERO_LOOK_CAPTURES;
const CHECK = '#check [data-slot=button]';
const SAME = 'The live page matches the canvas at all 5 widths.';

/** The blocks a Hero inserts below `before` (each `[block, wide, compact]`), with every frame's area. */
function heroPage(before = []) {
  const section = createM1Page();
  section.blocks = before.map(([block]) => block);
  for (const [name, frame] of Object.entries(section.layout.frames)) {
    frame.places = Object.fromEntries(before.map(([block, wide, compact]) =>
      [block.id, { area: name === 'wide' ? wide : compact }]));
  }
  const { state } = instantiateTemplate('hero', { section, doc: {}, schema: { type: 'page', fields: [] } });
  const { blocks, layout: { frames } } = state.section;
  return blocks.map((block) => ({ ...block, wide: frames.wide.places[block.id].area,
    compact: frames.compact.places[block.id].area }));
}

/** A Hero part's computed look, the same reader on the canvas and on /live. */
const partRead = (selector) => `(() => {
  const node = ${query(selector)};
  if (!node) return null;
  const s = getComputedStyle(node);
  return { tag: node.localName, size: s.fontSize, line: s.lineHeight, weight: s.fontWeight, colour: s.color,
    fill: s.backgroundColor, padding: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(' '),
    backdrop: (${BACKDROP})(node.parentElement) };
})()`;

/** The email's Hero rows: the title's and intro's size, and whether the action is the filled button. */
const emailRead = (ids) => `(async () => {
  const doc = await ${mailCopyIn()};
  const cell = (id) => doc?.querySelector('td[data-block-id="' + id + '"]');
  if (!doc || !cell(${JSON.stringify(ids[0])})) return null;
  const size = (node) => node && doc.defaultView.getComputedStyle(node).fontSize;
  const [head, lede, act] = ${JSON.stringify(ids)}.map(cell);
  const title = head.querySelector('h1, h2'), intro = lede?.firstElementChild, link = act?.querySelector('a');
  const filled = /CanvasText/.test(link?.getAttribute('style') ?? '');
  return { title: [title?.localName, size(title)], intro: size(intro), button: !!link?.closest('table') && filled,
    words: link?.textContent ?? null };
})()`;

test('a Hero reads as the page lead on Web, /live, Email and Terminal, light and dark, at 390 and 1280',
  { timeout: 600000, skip: !findChrome() }, async (t) => {
    const lead = heroPage();
    const [title, intro, action] = lead.map(({ id }) => id);
    const first = /** @type {Record<string, unknown>} */ (lead[0]);
    equal(first.level, 1, 'the Hero on a page with no heading is its level-1 heading');
    const look = await lookTab(t, lead, CAPTURES, { prove });
    const { evaluate, view, open, capture, choose, pick, seed, click, key } = look;
    const parts = (at) => Promise.all([title, intro, action].map((id) => evaluate(partRead(at(id)))));
    const results = [];
    for (const width of [390, 1280]) {
      for (const theme of ['light', 'dark']) {
        await view(width, theme);
        const label = `${width}-${theme}`;
        await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
        const canvas = await parts((id) => `[data-block-id=${id}] > :first-child`);
        await capture(`hero-canvas-${label}`, '[data-slot=agility-canvas]');
        await choose('email');
        const email = {};
        for (const mode of ['desktop', 'mobile']) {
          await pick('Preview width', mode);
          for (const dark of ['off', 'on']) {
            await pick('Dark-mode checks', dark);
            email[`${mode}-${dark}`] = await until(() => evaluate(emailRead([title, intro, action])), Boolean);
            await capture(`hero-email-${label}-${mode}-dark-${dark}`, '#mail-preview [data-slot=agility-mail-stage]');
          }
        }
        await pick('Preview width', 'desktop');
        await pick('Dark-mode checks', 'off');
        await choose('tui');
        const terminal = await until(() => evaluate(`${query('#tui-preview pre')}?.textContent ?? ''`),
          (text) => text.includes('═'));
        await capture(`hero-terminal-${label}`, '#tui-preview pre');
        await choose('web');
        await open('/live', `!!${query(`[data-block=${action}]`)}`, theme);
        const live = await parts((id) => `[data-block=${id}]`);
        await capture(`hero-live-${label}`, 'main[data-live]');
        results.push({ label, canvas, live, email, terminal });
      }
    }

    for (const { label, canvas, live, email, terminal } of results) {
      // The canvas sits on the editor's own ground, so only the parts themselves are compared.
      const own = ({ backdrop: _, ...part }) => part;
      deepEqual(canvas.map(own), live.map(own), `${label}: the canvas and /live draw the same Hero`);
      const [head, lede, button] = live;
      deepEqual([head.tag, head.size, head.weight, lede.tag, lede.size, button.tag, button.size, button.weight],
        ['h1', '40px', '700', 'p', '20px', 'a', '18px', '600'], `${label}: the lead sizes`);
      deepEqual([head.padding, lede.padding, button.padding],
        ['16px 0px 0px 0px', '0px 0px 8px 0px', '12px 24px 12px 24px'], `${label}: the room in the group`);
      // The proof's bar is AAA (judge.mjs): 7:1 for text under 18pt, which the intro and the button's words are.
      const [onPage, onFill] = [contrast(lede.colour, lede.backdrop), contrast(button.colour, button.fill)];
      ok(onPage >= 7, `${label}: the intro reads at AAA (${onPage.toFixed(2)}:1)`);
      ok(onFill >= 7, `${label}: the primary button's words read on its fill at AAA (${onFill.toFixed(2)}:1)`);
      for (const [mode, read] of Object.entries(email)) {
        deepEqual(read, { title: ['h1', '32px'], intro: '18px', button: true, words: 'Name this link' },
          `${label} ${mode}: the email Hero`);
      }
      const rows = terminal.split('\n').map((line) => line.slice(4, -2).trimEnd());
      const at = rows.indexOf('Introduce your page');
      equal(rows[at + 1], '═'.repeat(19), `${label}: the terminal title has the level-1 rule`);
      ok(rows.includes('[ Name this link ]'), `${label}: the terminal action is a button`);
    }

    // The 1px parity proof stays clean with a Hero on the page.
    await view(1280, 'light');
    await open('/', "document.querySelector('bp-agility')?.readOnly === false", 'light');
    const proof = async (name) => {
      await click(CHECK);
      const state = await until(() => evaluate(`${query('#proof-state')}.textContent`),
        (text) => text && !['Not checked yet', 'Checking…', 'Checking'].includes(text));
      const words = await evaluate(`['#proof-summary', '#proof-parity', '#proof-warnings']
        .map((id) => document.querySelector(id).textContent)`);
      await capture(name, '.details');
      return [state.split(' · ')[0], ...words];
    };
    const clean = await proof('hero-proof-lead');
    deepEqual(clean.slice(0, 2), ['Clean on Web', SAME], `the lead Hero proof: ${clean}`);

    // The /live button takes the focus ring from the keyboard.
    for (const theme of ['light', 'dark']) {
      await view(1280, theme);
      await open('/live', `!!${query(`[data-block=${action}]`)}`, theme);
      for (let step = 0; step < 6 && !await evaluate(`document.activeElement?.dataset.block === '${action}'`); step++)
        await key('Tab');
      const ring = await evaluate(`(() => { const a = document.activeElement;
        return [a.dataset.block, a.matches(':focus-visible'), getComputedStyle(a).boxShadow]; })()`);
      equal(ring[0], action, `${theme}: Tab reaches the Hero button`);
      ok(ring[1] && /\d+px/.test(ring[2]) && ring[2] !== 'none', `${theme}: the focus ring shows (${ring[2]})`);
      await capture(`hero-live-focus-1280-${theme}`, `[data-block=${action}]`);
    }

    // The canvas keeps the unlinked action with a hint; reader surfaces keep the title and intro.
    const unlinked = heroPage().map((block) => block.type === 'action' ? { ...block, href: '' } : block);
    await seed(unlinked);
    for (const [width, theme] of [[1280, 'light'], [390, 'dark']]) {
      await view(width, theme);
      await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
      const group = query(`[data-block-id=${action}]`);
      deepEqual(await evaluate(`[${group}.firstElementChild.getAttribute('href'),
        ${group}.querySelector('small')?.textContent, ${group}.getAttribute('aria-description')]`),
      [null, 'No URL yet', 'No URL yet']);
      await capture(`hero-no-url-canvas-${width}-${theme}`, '[data-slot=agility-canvas]');
      await choose('email');
      await capture(`hero-no-url-email-${width}-${theme}`, '#mail-preview');
      await choose('tui');
      await capture(`hero-no-url-terminal-${width}-${theme}`, '#tui-preview pre');
      await choose('web');
      await open('/live', `!!${query(`[data-block=${title}]`)}`, theme);
      equal(await evaluate(`!!${query(`[data-block=${action}]`)}`), false);
      await capture(`hero-no-url-live-${width}-${theme}`, 'main[data-live]');
    }
    await view(1280, 'light');
    await open('/', "document.querySelector('bp-agility')?.readOnly === false", 'light');
    const unlinkedProof = await proof('hero-no-url-proof');
    equal(unlinkedProof[0], 'Clean on Web');
    await until(() => evaluate(`${query('#proof-surfaces')}.innerText`),
      (note) => note.includes('Action “Name this link” has no URL yet.'));

    // Below the start page's level-1 heading, a Hero's title is level 2 at its own size, and the proof is clean.
    const welcome = { type: 'heading', id: 'welcome', level: 1, heading: 'Welcome' };
    const below = heroPage([[welcome, [1, 1, 2, 21], [1, 1, 2, 9]]]);
    const belowTitle = below.find(({ id }) => id.startsWith('hero-title'));
    equal(/** @type {Record<string, unknown>} */ (belowTitle).level, 2, 'the Hero below a level-1 heading is level 2');
    await seed(below);
    await open('/', "document.querySelector('bp-agility')?.readOnly === false", 'light');
    const [page, sub] = await Promise.all(['welcome', belowTitle.id]
      .map((id) => evaluate(partRead(`[data-block-id=${id}] > :first-child`))));
    deepEqual([page.tag, sub.tag], ['h1', 'h2']);
    ok(parseFloat(sub.size) < parseFloat(page.size), `the level-2 Hero title (${sub.size}) is smaller than the h1`);
    const honest = await proof('hero-below-heading-proof');
    deepEqual(honest.slice(0, 2), ['Clean on Web', SAME], `below a heading: ${honest}`);
    await capture('hero-below-heading-canvas-1280-light', '[data-slot=agility-canvas]');
    // Below a level-2 heading the page starts at level 2: the proof names that skip, and the Hero adds none.
    const section = { type: 'heading', id: 'section', level: 2, heading: 'Section' };
    const skipped = heroPage([[section, [1, 1, 2, 21], [1, 1, 2, 9]]]);
    await seed(skipped);
    await open('/', "document.querySelector('bp-agility')?.readOnly === false", 'light');
    const warned = await proof('hero-below-h2-proof');
    equal(warned[0], 'Blocked', `below a level-2 heading: ${warned}`);
    const rows = await evaluate("[...document.querySelectorAll('#proof-issues li')].map((li) => li.firstChild.data)");
    equal(rows.length, 1, `one skip, the page's own: ${rows}`);
    ok(rows[0].startsWith('Heading “Section” starts at level 2'), rows[0]);
  });
