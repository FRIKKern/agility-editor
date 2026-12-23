// LAB, never merge: pictures and measures of the top row, on this tree and on the one before it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { devLooks } from '../test-support/dev-looks.mjs';
import { createNewPage } from '../src/model/new-page.js';

const OUT = process.env.LAB_OUT, BEFORE = process.env.LAB_BEFORE === '1';
mkdirSync(OUT, { recursive: true });
const photo = `data:image/jpeg;base64,${readFileSync(process.env.LAB_PHOTO).toString('base64')}`;
const P = (text) => ({ type: 'paragraph', text });
const BLOCKS = [{ type: 'heading', level: 1, heading: 'A quiet day on the river' },
  P('Rent a boat for an hour or a day. We open when the ice is gone.'),
  P('The first boats go out at eight, when the fog still lies on the water. Bring a warm coat.'),
  { type: 'figure', src: photo, alt: 'A calm river between green trees', caption: 'The river by the landing.' },
  P('You row upstream first, past the mill and the two islands, while your arms are fresh.'),
  { type: 'heading', level: 2, heading: 'Before you go' },
  P('Everyone on board wears a life jacket, also those who swim well. We have them in all sizes.'),
  P('After an hour there is a landing where you can tie up and eat. Bring something warm to drink.'),
  P('Come back before the bridge closes at dusk.'),
].map((block, i) => ({ id: `r${i + 1}`, ...block }));
function article() {
  const page = createNewPage(), { frames } = page.layout;
  page.blocks = structuredClone(BLOCKS);
  frames.wide.places = Object.fromEntries(BLOCKS.map(({ id }, i) => [id, { area: [i + 1, 5, i + 2, 21] }]));
  frames.compact.places = Object.fromEntries(BLOCKS.map(({ id }, i) => [id, { area: [i + 1, 1, i + 2, 9] }]));
  return page;
}
const FACTS = `(() => { const r1 = (n) => Math.round(n * 10) / 10, top = document.querySelector('.top');
  const words = [...document.querySelectorAll('.top h1, .top button, .top a, .top span[data-slot=button], .top [role=radio], '
    + '[data-slot=agility-said-line] p, [data-slot=agility-bar] [data-slot=button], [data-slot=agility-bar] [role=radio]')]
    .filter((n) => n.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && n.textContent.trim()
      && !n.closest('[data-slot=popover-content], ui-popover-content') && getComputedStyle(n).clipPath !== 'inset(50%)')
    .map((n) => { const range = new Range(); range.selectNodeContents(n); const r = range.getBoundingClientRect(),
      b = n.getBoundingClientRect(), s = getComputedStyle(n);
      return [n.textContent.trim().slice(0, 40), 'letters ' + r1(r.left) + '-' + r1(r.right), 'box ' + r1(b.left) + '-' + r1(b.right),
        'y ' + r1(b.top) + '-' + r1(b.bottom), s.fontWeight, s.color, s.backgroundColor].join(' | '); });
  const t = document.querySelector('[data-slot=agility-canvas] h1')?.getBoundingClientRect(), h = top.getBoundingClientRect();
  return JSON.stringify({ header: [r1(h.top), r1(h.bottom)], title: t && r1(t.top), scrollY: Math.round(scrollY),
    pad: document.documentElement.style.scrollPaddingTop, sideways: document.documentElement.scrollWidth - innerWidth, words }, null, 1); })()`;
const EDITOR = "document.querySelector('bp-agility')";

const WIDTHS = (process.env.LAB_WIDTHS ?? '1440,768,390').split(',').map(Number), ONLY = process.env.LAB_LIGHT === '1';
for (const width of WIDTHS) {
  test(`pictures at ${width}`, { timeout: 360000 }, async (t) => {
    const mouse = width > 600, tab = await devLooks(t, createNewPage, mouse);
    const { evaluate, send, wait, key } = tab;
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style'); s.textContent = ":root{--ui-font-sans:'Liberation Sans',Arial,sans-serif !important}";
      document.head.append(s); }); localStorage.setItem('agility.writing-help', '1');` });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    let at = '';
    const rest = () => evaluate('new Promise((done) => setTimeout(done, 500))');
    const shoot = async (name, close = false) => {
      await rest();
      const file = `${at}-${name}`, { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
      writeFileSync(`${OUT}/${file}.jpg`, Buffer.from(data, 'base64'));
      if (close) {
        const { data: row } = await send('Page.captureScreenshot', { format: 'png',
          clip: { x: 0, y: 0, width, height: width > 600 ? 120 : 200, scale: 2 } });
        writeFileSync(`${OUT}/${file}-row.png`, Buffer.from(row, 'base64'));
      }
      writeFileSync(`${OUT}/${file}.json`, await evaluate(FACTS));
    };
    const point = async (x, y, press = 0) => {
      if (mouse) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      for (let n = 1; n <= press; n++) for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: n });
      }
    };
    const on = (sel) => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + Math.min(60, r.width / 2), r.top + Math.min(20, r.height / 2)]; })()`);
    const press = async (sel, n = 1) => { const [x, y] = await on(sel); await point(x, y, n); };
    const scene = async (name, run) => {
      const from = Date.now();
      try { await run(); console.log(`scene ${at} ${name} ${Date.now() - from} ms`); } catch (error) { console.log(`SCENE ${at} ${name}: ${error.message}`); await shoot(`${name}-stopped`).catch(() => {}); }
    };
    for (const [scheme, font] of [['light', 16], ['dark', 16], ['light', 32]]) {
      if ((font === 32 && (BEFORE || width === 1024)) || (ONLY && (scheme === 'dark' || font === 32)) || (width === 1024 && scheme === 'dark')) continue;
      at = `${width}-${scheme}${font === 32 ? '-200' : ''}`;
      const full = scheme === 'light';
      // As dev-looks' open, but it asks for no frame: which one large text gives is for the pictures to show.
      const open = async (page) => {
        await send('Page.navigate', { url: 'about:blank' });
        await wait(`location.href === 'about:blank' && document.readyState === 'complete'`);
        await send('Emulation.setDeviceMetricsOverride', { width, height: width === 390 ? 844 : 900, deviceScaleFactor: 1, mobile: false });
        await send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
        if (page) {
          const put = await fetch(new URL('/api/draft', tab.server.url), { method: 'PUT', body: JSON.stringify({ section: page, fields: [] }) });
          if (!put.ok) throw new Error(`the page was refused: ${await put.text()}`);
        }
        await send('Page.navigate', { url: new URL('/', tab.server.url).href });
        await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false`);
        await evaluate('document.fonts.ready.then(() => true)');
        await point(width - 40, 700); await rest();
      };
      await scene('blank', async () => {
        await fetch(new URL('/api/reset', tab.server.url), { method: 'POST' });
        await open(null); await shoot('1-blank', true);
      });
      await scene('words', async () => { await open(article()); await shoot('2-words', true); });
      await scene('writing', async () => {
        await evaluate(`${EDITOR}.focusBlock('r2')`); await key('Enter'); await rest(); await key('End');
        await send('Input.insertText', { text: ' Dogs are welcome.' }); await shoot('3-writing', true);
        await key('Escape'); await rest(); await shoot('4-written', true);
      });
      await scene('scrolled', async () => {
        await evaluate(`${EDITOR}.select([]); scrollTo(0, 500)`); await shoot('5-scrolled', true);
        await evaluate(`${EDITOR}.focusBlock('r6')`); await rest(); await evaluate('scrollBy(0, 300)'); await rest();
        await evaluate(`document.querySelector('[data-block-id=r4]').scrollIntoView({ block: 'start' }); ${EDITOR}.focusBlock('r4')`);
        await shoot('6-scrolled-chosen');
      });
      if (full) await scene('error', async () => {
        await open(article());
        await evaluate(`(() => { const real = fetch; window.fetch = async (to, init) => init?.method === 'PUT'
          ? Response.json({ error: 'Something went wrong.' }, { status: 500 }) : real(to, init); })()`);
        await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'r2', set: { text: 'Rent a boat.' } })`);
        await wait(`!document.querySelector('#retry-save').hidden`); await shoot('7-not-saved', true);
      });
      await scene('passed', async () => {
        await open(article());
        await evaluate(`(() => { const real = fetch; window.fetch = async (to, init) => String(to) === '/api/proof'
          ? Response.json({ bundle: { rev: ${EDITOR}.rev, laws: [], status: 'pass', diffs: [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 })) } }) : real(to, init); })()`);
        await press('#check [data-slot=button]');
        await wait(`/^Clean/.test(document.querySelector('#proof-state').textContent)`);
        await shoot('8-just-passed'); await evaluate('scrollTo(0, 0)'); await shoot('8-passed', true);
      });
      if (full && !BEFORE) await scene('message', async () => {
        await open(article()); await evaluate(`${EDITOR}.focusBlock('r6')`);
        await key('ArrowDown', 'ArrowDown', 1); await rest(); await rest(); await point(width - 40, 700); await evaluate('scrollTo(0, 0)'); await shoot('13-message', true);
        const more = '[data-slot=agility-said-open]';
        if (await evaluate(`!!document.querySelector('${more}:not([hidden])')`)) { await press(more); await shoot('13-message-whole', true); await key('Escape'); }
        await evaluate('scrollTo(0, 400)'); await shoot('13-message-scrolled');
      });
      if (full && !BEFORE && !ONLY) {
        await scene('more', async () => { await open(article()); await press('#more button'); await shoot('9-more'); });
        await scene('view', async () => {
          await press('#more ui-button[aria-label=View] [data-slot=button]'); await shoot('9-view-from-more');
          await key('Escape'); await point(width - 40, 700); await shoot('9-view-shut');
        });
        await scene('email', async () => {
          await open(article());
          if (await evaluate(`!document.querySelector('[data-slot=agility-surface-bar] [value=email]').checkVisibility()`)) { await press('#more button'); await rest(); }
          await press('[data-slot=agility-surface-bar] [value=email]'); await rest(); await shoot('10-email', true);
          await point(...await on('#more button')); await evaluate('scrollTo(0, 400)'); await shoot('10-email-scrolled');
        });
        await scene('tab', async () => {
          await open(article()); await evaluate(`document.querySelector('[data-slot=agility-block-popover] button').focus()`);
          const names = [];
          for (let i = 0; i < 16; i++) {
            names.push(await evaluate(`(() => { const n = document.activeElement, r = n.getBoundingClientRect(); return [(n.closest('ui-button')?.getAttribute('aria-label') ?? n.textContent.trim()).slice(0, 24), Math.round(r.left), Math.round(r.top)].join(' '); })()`));
            if (await evaluate(`!!document.activeElement.closest('[data-slot=agility-canvas]')`)) break;
            await key('Tab');
            if (/^Wide|^Compact|^View/.test(names.at(-1))) await shoot('11-tab-to-the-bar');
          }
          // Whether focus in the row moves a page that is scrolled.
          const jumps = [];
          for (const sel of ['#more button', '#check button', '[data-slot=agility-publish] [data-slot=button]', '[data-slot=agility-view] button']) {
            await evaluate(`document.activeElement.blur(); scrollTo(0, 500)`); await rest();
            const was = await evaluate('scrollY'); await evaluate(`document.querySelector('${sel}').focus()`); await rest();
            jumps.push([sel, was, await evaluate('scrollY')]);
          }
          names.push(jumps);
          writeFileSync(`${OUT}/${at}-tab.json`, JSON.stringify(names));
        });
        if (mouse) await scene('chosen', async () => { await open(article()); await evaluate(`${EDITOR}.focusBlock('r2')`); await shoot('12-chosen', true); });
      }
    }
  });
}
