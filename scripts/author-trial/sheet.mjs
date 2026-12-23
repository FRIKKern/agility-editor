// Pictures of the writing page: sheet.mjs <out> <stories> <widths> <schemes>. The same page and steps in each version.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { author } from './author.mjs';
import { hands } from './hands.mjs';
const [what = 'first', editions = 'a,b', widths = '1440,390', schemes = 'light', minutes = '8'] = process.argv.slice(2);
const root = resolve(import.meta.dirname, '../..'), out = `${root}/out-${what}`, TREE = process.env.TREE ?? `${root}/tree`;
const BEFORE = process.env.BEFORE;
mkdirSync(out, { recursive: true });
const own = (dir, path) => import(pathToFileURL(`${dir}/${path}`).href);
const src = `data:image/jpeg;base64,${JSON.parse(readFileSync(new URL('./photo.json', import.meta.url), 'utf8')).jpg}`;
const P = (text) => ({ type: 'paragraph', text }), H = (heading) => ({ type: 'heading', level: 2, heading });
const BLOCKS = [{ type: 'heading', level: 1, heading: 'A quiet day on the river' },
  P('Rent a boat for an hour or a day. We open when the ice is gone.'),
  { type: 'figure', src, alt: process.env.ALT ?? 'A calm river between green trees', caption: 'The river by the landing, a little after seven.' },
  P('The first boats go out at eight, when the fog still lies on the water. Bring a warm coat. The wind is colder than it looks from the bank.'),
  P('You row upstream first, past the mill and the two islands, while your arms are fresh. After an hour there is a landing where you can tie up and eat.'),
  H('Before you go'),
  P('Everyone on board wears a life jacket, also those who swim well. We have them in all sizes, and they are part of the price.'),
  { type: 'list', items: ['Something warm to drink', 'A dry pair of socks', 'A map, for there is no signal past the mill'] },
  { type: 'quote', text: 'You hear the water before you see it.', attribution: 'Ingrid, who rents out the boats' },
  P('Come back before the bridge closes at dusk.'),
].map((block, i) => ({ id: `r${i + 1}`, ...block }));
// The picture for the front page. The lake is painted by numbers (lake.mjs), and the words are made up.
const lake = () => `data:image/jpeg;base64,${JSON.parse(readFileSync(new URL('./lake.json', import.meta.url), 'utf8')).jpg}`;
const GOING = 'We leave the oars in the boat and let it drift. Nobody says anything for a while. Somewhere behind the reeds a bird begins a song, changes its mind, and', BEGUN = 'We leave the oars in the boat and let it drift.';
const FRONT = () => [{ type: 'heading', level: 1, heading: 'The last light on the lake' },
  P('By nine the wind has gone, and the water lies so still that the hills stand in it twice.'), P(BEGUN),
  { type: 'figure', src: lake(), alt: 'A rowing boat on a still lake in the evening, with hills behind it', caption: 'Half past nine, and still light enough to read by.' },
  P('In the morning there will be coffee on the jetty, and a towel that never quite dries.'),
].map((block, i) => ({ id: `r${i + 1}`, ...block }));
async function fill(url, blocks = BLOCKS) {
  const at = new URL('/api/draft', url), draft = await (await fetch(at)).json(), { frames } = draft.section.layout;
  draft.section.blocks = blocks;
  frames.wide.places = Object.fromEntries(blocks.map(({ id }, i) => [id, { area: [i + 1, 5, i + 2, 21] }]));
  frames.compact.places = Object.fromEntries(blocks.map(({ id }, i) => [id, { area: [i + 1, 1, i + 2, 9] }]));
  const put = await fetch(at, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(draft) });
  if (put.status !== 200) throw new Error(`the page was refused: ${put.status} ${(await put.text()).slice(0, 300)}`);
}
const FACTS = `(() => { const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); };
  const bar = document.querySelector('[data-slot=agility-bar]'), words = [...document.querySelectorAll('.top button, .top a, [data-slot=agility-bar] [data-slot=button], [data-slot=agility-bar] [role=radio]')]
    .filter((el) => el.checkVisibility()).map((el) => { const s = getComputedStyle(el), r = el.getBoundingClientRect(); return [el.textContent.trim(), Math.round(r.left), Math.round(r.width), Math.round(r.height), s.color, s.backgroundColor, s.borderTopColor, el.dataset.variant ?? ''].join(' | '); });
  return JSON.stringify({ scrollY: Math.round(scrollY), sideways: document.documentElement.scrollWidth - innerWidth, header: box(document.querySelector('.top')), bar: box(bar), barMarks: bar.getAttributeNames().join(' '),
    editor: box(document.querySelector('bp-agility')), canvas: box(document.querySelector('[data-slot=agility-canvas]')), title: box(document.querySelector('[data-block-id] h1')), inspector: box(document.querySelector('.inspector')), ground: getComputedStyle(document.body).backgroundColor, words }, null, 1); })()`;
const chromeTree = BEFORE ?? TREE;
if (what === 'dry') {
  const server = await (await own(TREE, 'scripts/dev.mjs')).startDevServer(4187);
  await fill(server.url);
  const html = await (await fetch(server.url)).text();
  console.log('page taken; look in the page:', html.includes('writing-page.css'), (await fetch(new URL('/src/chrome/writing-page.css', server.url))).status);
  await server.close(); process.exit(0);
}
const chrome = await own(TREE, 'scripts/lib/chrome.mjs');
const port = await chrome.freePort();
let pid, ended = false, bad = 0;
const end = async (code) => { if (ended) return; ended = true;
  if (pid) await chrome.stopOwnedChrome(port, pid).catch((e) => console.log(String(e))); process.exit(code); };
setTimeout(() => { console.log('TIME IS UP'); void end(3); }, Number(minutes) * 60000).unref();
const stories = {
  rest: async (me, hand, see) => { await see('at rest'); },
  chosen: async (me, hand, see, wide) => {
    const b = await hand.bring(BLOCKS[2].alt, 0, 130); if (!b) throw new Error('no picture');
    await me.clickAt(b.x, b.top + b.height * 0.4); await me.wait(400); await see('picture chosen');
    const t = await me.box('The first boats go out'); await me.clickAt(t.left + (wide ? 220 : 60), t.top + 16); await me.wait(400); await see('text chosen');
  },
  first: async (me, hand, see, wide) => {
    const t = await me.box('Rent a boat'); await me.clickAt(t.left + (wide ? 220 : 60), t.top + 16, { times: 2 }); await me.wait(400); await see('the first text ever');
  },
  writing: async (me, hand, see, wide) => {
    const press = async (words, times) => { const t = await me.box(words); await me.clickAt(t.left + (wide ? 220 : 60), t.top + 16, { times }); await me.wait(300); };
    // One text written and closed, so there is something to undo; then another is open.
    await press('Come back before', 2); await me.key('End'); await me.type(' We wait for you.', 15); await me.key('Escape'); await me.wait(500);
    await me.evaluate('scrollTo(0, 0)'); await me.wait(200);
    await press('Rent a boat', 2);
    if (wide) await me.mouse('mouseMoved', 900, 560);
    await me.key('End'); await me.type(' Dogs are welcome', 15);
    // The caret blinks: until it is drawn.
    for (let i = 0; i < 6; i++) { await me.wait(180); await see(`while writing ${i}`); }
    if (!wide) { await me.tab.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 380, y: 600 }] }); await me.tab.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await me.wait(600); await see('after writing'); }
  },
  more: async (me, hand, see) => { await me.click('More', { role: 'button' }); await me.wait(500); await see('More open');
    await me.click('View', { role: 'button' }); await me.wait(500); await see('View from More'); },
  // Right before and right after the press on the title.
  press: async (me, hand, see) => { await see('before the press'); const t = await me.box('A quiet day'); await me.clickAt(t.left + 60, t.top + 24, { times: 2 }); await me.wait(300);
    for (let i = 0; i < 4; i++) { await me.wait(180); await see(`after the press ${i}`); } },
  // A film: the row comes and goes with the mouse, then with writing. The frames and their times; put together elsewhere.
  film: async (me) => {
    const dir = `${out}/film-frames`; mkdirSync(dir, { recursive: true });
    const { state } = me.tab, times = []; let n = 0, first = 0;
    state.frame = ({ data, metadata }) => { first ||= metadata.timestamp; const name = `f${String(n++).padStart(4, '0')}.jpg`;
      writeFileSync(`${dir}/${name}`, Buffer.from(data, 'base64')); times.push([name, metadata.timestamp - first]); };
    const glide = async (x1, y1, x2, y2, ms = 700) => { for (let i = 1; i <= 24; i++) { await me.mouse('mouseMoved', x1 + (x2 - x1) * i / 24, y1 + (y2 - y1) * i / 24); await me.wait(ms / 24); } };
    await me.mouse('mouseMoved', 760, 620); await me.wait(300);
    await me.tab.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: 1440, maxHeight: 900 });
    await me.wait(1200); await glide(760, 620, 300, 76); await me.wait(1300); await glide(300, 76, 760, 620); await me.wait(1200);
    const t = await me.box('Rent a boat'); await glide(760, 620, t.left + 240, t.top + 16);
    await me.clickAt(t.left + 240, t.top + 16, { times: 2 }); await me.key('End'); await me.wait(400);
    await me.type(' Dogs are welcome.', 60); await me.wait(900); await me.key('Escape'); await me.wait(1500);
    await glide(t.left + 240, t.top + 16, 760, 620); await me.wait(800);
    await me.tab.send('Page.stopScreencast');
    writeFileSync(`${dir}/times.json`, JSON.stringify(times)); await me.log(`FILM ${n} frames`);
  },
  key: async (me, hand, see) => { await me.evaluate(`document.querySelector('[data-block-id=r2]').focus()`); await me.key('Enter'); await me.wait(500); await see('opened by key'); },
  scrolled: async (me, hand, see) => { await me.mouse('mouseMoved', 700, 500); await me.wheel(700, undefined, 500); await me.wait(300); await see('scrolled'); },
  wanted: async (me, hand, see) => {
    await me.mouse('mouseMoved', 700, 60); await me.wait(400); await see('pointer at the top');
    await me.mouse('mouseMoved', 700, 600); await me.wait(400); await see('pointer away again');
    await me.wheel(700, undefined, 500); await me.wait(300); await see('scrolled with the pointer away');
    await me.mouse('mouseMoved', 700, 20); await me.wait(400); await see('scrolled with the pointer at the top');
    await me.evaluate('scrollTo(0, 0)'); await me.mouse('mouseMoved', 700, 600); await me.wait(300);
    for (let i = 0; i < 14; i++) { await me.key('Tab'); if (await me.evaluate(`!!document.activeElement?.closest('[data-slot=agility-bar]')`)) break; }
    await me.wait(300); await see('by Tab'); await me.at('after Tab');
  },
  // For each heading, in the canvas and on the live page: the font it is drawn with and the sizes the check compares.
  measure: async (me, hand, see) => {
    const found = {}, { send } = me.tab;
    await send('DOM.enable'); await send('CSS.enable');
    const read = async (where) => {
      const list = JSON.parse(await me.evaluate(`JSON.stringify([...document.querySelectorAll('${where === 'live' ? '' : 'bp-agility [data-slot=agility-canvas] '}:is(h1, h2)')]
        .filter((el) => el.checkVisibility()).map((el, i) => { el.dataset.measured = i; const s = getComputedStyle(el), r = el.getBoundingClientRect();
          return { words: el.textContent.trim(), asked: s.fontFamily, fontSize: s.fontSize, fontWeight: s.fontWeight, lineHeight: s.lineHeight, overflow: s.overflow, paddingBlock: s.paddingBlock,
            height: r.height, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, over: el.scrollHeight - el.clientHeight, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }; }))`));
      const { root: node } = await send('DOM.getDocument');
      for (const [i, one] of list.entries()) {
        const { nodeId } = await send('DOM.querySelector', { nodeId: node.nodeId, selector: `[data-measured="${i}"]` });
        one.drawnWith = (await send('CSS.getPlatformFontsForNode', { nodeId })).fonts;
      }
      found[where] = list;
    };
    await read('canvas');
    await stories.passed(me, hand, see);
    found.check = await me.evaluate(`document.querySelector('#proof-status').innerText`);
    found.browser = await me.evaluate('navigator.userAgent');
    await me.open('/live'); await me.wait(500); await read('live');
    const at = await me.evaluate('innerWidth');
    writeFileSync(`${out}/headings-${at}.json`, JSON.stringify(found, null, 1));
    writeFileSync(`${out}/page.json`, await me.evaluate("fetch('/api/draft').then((r) => r.text())"));
    await me.log(`MEASURED ${at} ${found.live.map(({ words, over }) => `${words}: ${over} px`).join(' | ')}`);
  },
  // A message with a button while one writes on a phone, short and long. Made up, in the page's own place for it.
  message: async (me, hand, see) => {
    const t = await me.box('Rent a boat'); await me.clickAt(t.left + 60, t.top + 16, { times: 2 }); await me.wait(600);
    for (const words of ['Blank again.', 'The page is blank again, as new.']) {
      await me.evaluate(`document.getElementById('made-up')?.remove(); Promise.all([import('/src/chrome/said-place.js'), import('/src/chrome/button.js')]).then(([{ putSaid }, { createChromeButton }]) => {
        const line = document.createElement('p'), { host, setDisabled } = createChromeButton(document, 'Undo reset', () => {}); setDisabled(false);
        line.style.margin = '0'; line.textContent = ${JSON.stringify(words)}; putSaid(document.querySelector('bp-agility'), [line, host], 'error'); line.parentElement.id = 'made-up'; return true; })`);
      await me.wait(500); await see(`message ${words.length}`);
    }
  },
  // The same article through Check page, with this machine's own fonts.
  frontcheck: async (me, hand, see) => stories.passed(me, hand, see),
  // The top row twice while one writes: with BarkUI's knit corners, and with round ones of the same size. Only in this browser.
  frontcorners: async (me) => {
    const { send } = me.tab, dir = `${out}/corners`; mkdirSync(dir, { recursive: true });
    const scheme = await me.evaluate("matchMedia('(prefers-color-scheme: dark)').matches") ? 'dark' : 'light';
    // Two steps, and one of them taken back: then both Undo and Redo have something to do.
    for (const words of [' But that is a long way off.', ' Tonight there is only this.']) { await me.evaluate(`document.querySelector('bp-agility').focusBlock('r5')`); await me.key('Enter'); await me.key('End'); await me.type(words, 5); await me.key('Escape'); await me.wait(700); }
    await me.evaluate("document.querySelector('bp-agility').undo()"); await me.wait(700);
    const t = await me.box('We leave the oars'); await me.clickAt(t.left + 200, t.top + 14, { times: 2 }); await me.key('End'); await me.type(GOING.slice(BEGUN.length), 8); await me.mouse('mouseMoved', 1300, 860);
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }); await me.evaluate('scrollTo(0, 0)'); await me.wait(1200);
    const places = () => me.evaluate(`JSON.stringify([...document.querySelectorAll('.top *, [data-slot=agility-bar] *')].map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(' '); }))`);
    const shoot = async (kind) => { const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1440, height: 110, scale: 1 } }); writeFileSync(`${dir}/${kind}-${scheme}.png`, Buffer.from(data, 'base64')); };
    await shoot('knit'); const before = await places();
    const changed = await me.evaluate(`JSON.stringify([...document.querySelectorAll('.top *, [data-slot=agility-bar] *')].filter((el) => getComputedStyle(el).clipPath.startsWith('polygon')).map((el) => {
      const seen = el.checkVisibility() && getComputedStyle(el).borderTopColor;
      for (const [name, value] of [['clip-path', 'none'], ['background-image', 'none'], ['border-radius', '4px']]) el.style.setProperty(name, value, 'important');
      return [el.dataset.slot, el.textContent.trim().slice(0, 20), seen, getComputedStyle(el).borderTopWidth].join(' | '); }))`);
    await me.wait(400); await shoot('smooth');
    await me.log(`CORNERS ${scheme} ${changed} nothing moved: ${before === await places()} left: ${await me.evaluate(`[...document.querySelectorAll('.top *, [data-slot=agility-bar] *')].filter((el) => getComputedStyle(el).clipPath.startsWith('polygon')).length`)}`);
  },
  // The top row while one writes: as it is, and in the quiet profile. Settings put in this browser only; no code changed.
  frontprofile: async (me) => {
    const { send } = me.tab, dir = `${out}/profile`; mkdirSync(dir, { recursive: true });
    // Both get the same plain sans that stands nearest to a Mac's: this machine's own first choice is far wider.
    await me.evaluate(`document.documentElement.style.setProperty('--ui-font-sans', '"Liberation Sans", Arial, sans-serif')`);
    for (const words of [' But that is a long way off.', ' Tonight there is only this.']) { await me.evaluate(`document.querySelector('bp-agility').focusBlock('r5')`); await me.key('Enter'); await me.key('End'); await me.type(words, 5); await me.key('Escape'); await me.wait(700); }
    await me.evaluate("document.querySelector('bp-agility').undo()"); await me.wait(700);
    const t = await me.box('We leave the oars'); await me.clickAt(t.left + 200, t.top + 14, { times: 2 }); await me.key('End'); await me.type(GOING.slice(BEGUN.length), 8); await me.mouse('mouseMoved', 1300, 860);
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }); await me.evaluate('scrollTo(0, 0)'); await me.wait(1200);
    const HELP = `const ink = (el) => { const r = document.createRange(); r.selectNodeContents(el); const b = r.getBoundingClientRect(); return { l: b.left, r: b.right, y: (b.top + b.bottom) / 2 }; };
      const bar = document.querySelector('[data-slot=agility-bar]'), top = document.querySelector('.top'), byText = (root, words) => [...root.querySelectorAll('button, a, h1, [role=radio]')].find((el) => el.textContent.trim() === words && el.checkVisibility());
      const W = { Agility: top.querySelector('h1'), Block: byText(top, '+ Block'), Undo: bar.querySelector('ui-button[aria-label=Undo] [data-slot=button]'), Redo: bar.querySelector('ui-button[aria-label=Redo] [data-slot=button]'), Web: byText(top, 'Web'), Email: byText(top, 'Email'), Terminal: byText(top, 'Terminal'), Live: byText(top, 'Live page'), More: byText(top, 'More'), Check: byText(top, 'Check page'), Publish: byText(top, 'Publish request') };`;
    const facts = () => me.evaluate(`(() => { ${HELP} const r = (n) => Math.round(n * 10) / 10; const seen = Object.entries(W).filter(([, el]) => el).map(([k, el]) => { const i = ink(el), s = getComputedStyle(el); return [k, r(i.l), r(i.r), r(i.y), s.fontWeight, s.fontSize, s.color, s.fontFamily.slice(0, 20)].join(' '); });
      const g = document.querySelector('.top [data-slot=segmented-control-indicator]').getBoundingClientRect(); return JSON.stringify({ seen, frame: [g.left, g.top, g.width, g.height].map(r), title: r(document.querySelector('[data-block-id] h1').getBoundingClientRect().top), wide: document.documentElement.scrollWidth }); })()`);
    // The caret blinks: keep the frame of six that has it (the largest difference in the text's own box is not needed; all are kept).
    const shoot = async (kind) => { for (let i = 0; i < 5; i++) { await me.wait(170); const { data } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${dir}/${kind}-${i}.png`, Buffer.from(data, 'base64')); } };
    await shoot('today'); await me.log(`TODAY ${await facts()}`);
    await me.evaluate(`(() => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(readFileSync(new URL('./quiet.css', import.meta.url), 'utf8'))}; document.head.append(s);
      const bar = document.querySelector('[data-slot=agility-bar]'); bar.style.minBlockSize = bar.getBoundingClientRect().height + 'px'; document.documentElement.dataset.profile = 'quiet'; document.querySelector('#check [data-slot=button]').dataset.variant = 'ghost'; })()`);
    await me.wait(900);
    // Only for show: each word is moved to its place, measured from letter to letter.
    await me.evaluate(`(() => { ${HELP}
      const shift = (el, x, y = 0) => { el.style.translate = x + 'px ' + y + 'px'; }, control = W.Web.closest('[data-slot=segmented-control]');
      const row = ink(W.Agility).y; let at = ink(W.Agility).r;
      shift(W.Agility, 16 - ink(W.Agility).l); at = ink(W.Agility).r;
      for (const [k, room] of [['Block', 40], ['Undo', 40], ['Redo', 20]]) { const i = ink(W[k]); shift(W[k], at + room - i.l, k === 'Block' ? 0 : ink(W.Block).y - i.y); at = ink(W[k]).r; }
      shift(W.Check, innerWidth - 16 - ink(W.Check).r); at = ink(W.Check).l;
      shift(W.More, at - 40 - ink(W.More).r); at = ink(W.More).l;
      shift(control, at - 40 - ink(W.Terminal).r); return row; })()`);
    await me.wait(500); await shoot('quiet'); await me.log(`QUIET ${await facts()}`);
    // One picture: today above, the profile under it, each at its real size.
    const high = 640, img = (kind) => `data:image/png;base64,${[0, 1, 2, 3, 4].map((i) => readFileSync(`${dir}/${kind}-${i}.png`)).sort((a, b) => b.length - a.length)[0].toString('base64')}`; // the largest has the caret
    const { frameTree } = await send('Page.getFrameTree');
    const sheet = (list) => `<!doctype html><meta charset=utf-8><style>body{margin:0;background:#e9e7e2;font:15px "Liberation Sans",Arial;color:#3a3936}p{margin:0;padding:22px 16px 12px}div{height:${high}px;background-size:1440px 900px;background-repeat:no-repeat}</style>${list.map(([kind, words]) => `<p>${words}<div style="background-image:url(${img(kind)})"></div>`).join('')}`;
    await me.tab.send('Page.navigate', { url: 'about:blank' }); await me.wait(600);
    const tree = await send('Page.getFrameTree');
    for (const [name, list] of [['one-picture', [['today', 'I dag'], ['quiet', 'Med Agilitys egen profil']]], ['one-picture-new-first', [['quiet', 'Med Agilitys egen profil'], ['today', 'I dag']]]]) {
      await send('Page.setDocumentContent', { frameId: (tree ?? { frameTree }).frameTree.frame.id, html: sheet(list) }); await me.wait(900);
      const all = await me.evaluate('document.documentElement.scrollHeight'); await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: all, deviceScaleFactor: 2, mobile: false }); await me.wait(500);
      const { data } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${dir}/${name}.png`, Buffer.from(data, 'base64'));
    }
  },
  front: async (me) => {
    const { send } = me.tab, dir = `${out}/front`; mkdirSync(dir, { recursive: true });
    const dark = await me.evaluate("matchMedia('(prefers-color-scheme: dark)').matches");
    // Two steps, and one of them taken back: then both Undo and Redo have something to do.
    for (const words of [' But that is a long way off.', ' Tonight there is only this.']) { await me.evaluate(`document.querySelector('bp-agility').focusBlock('r5')`); await me.key('Enter'); await me.key('End'); await me.type(words, 5); await me.key('Escape'); await me.wait(700); }
    await me.evaluate("document.querySelector('bp-agility').undo()"); await me.wait(700);
    const shoot = async (kind, w, h, scale, { whole = false, clip = undefined } = {}) => {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false }); await me.wait(500);
      // The window ends right under the picture's caption, and cuts no line in two.
      if (whole) { h = Math.ceil(await me.evaluate("document.querySelector('[data-block-id=r4]').getBoundingClientRect().bottom")) + 14; await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false }); }
      await me.evaluate('scrollTo(0, 0)'); await me.wait(900);
      for (let i = 0; i < 6; i++) { await me.wait(170); const { data } = await send('Page.captureScreenshot', { format: 'png', ...clip ? { clip: { ...clip, scale: 1 } } : {} }); writeFileSync(`${dir}/${kind}-${dark ? 'dark' : 'light'}-${i}.png`, Buffer.from(data, 'base64')); } };
    const t = await me.box('We leave the oars'); await me.clickAt(t.left + 200, t.top + 14, { times: 2 }); await me.key('End'); await me.type(GOING.slice(BEGUN.length), 8); await me.mouse('mouseMoved', 1300, 860);
    await me.log(`FRONT ${await me.evaluate(`JSON.stringify([...document.querySelectorAll('[data-slot=agility-bar] ui-button')].map((b) => b.ariaLabel + ' ' + !b.hasAttribute('disabled')))`)}`);
    await shoot('a-whole-sheet', 1440, 900, 2); await shoot('b-wide', 1600, 1000, 2, { whole: true }); await shoot('c-close', 1440, 900, 3, { clip: { x: 0, y: 0, width: 1100, height: 690 } });
  },
  // A new page as the server gives it: as it opens, the title written, on to the text, and closed again.
  blank: async (me, hand, see, wide) => {
    await see('as it opens');
    const open = `!!document.querySelector('[data-slot=agility-text]')`;
    if (!await me.evaluate(open)) { const t = JSON.parse(await me.evaluate(`JSON.stringify(document.querySelector('[data-slot=agility-canvas] [data-block-id]').getBoundingClientRect())`));
      await me.clickAt(t.left + 60, t.top + t.height / 2); await me.wait(600); await see('the title tapped'); }
    await me.type('A quiet day on the river', 20); await me.wait(200); await see('the title written');
    if (wide) await me.key('Enter');
    else { const t = JSON.parse(await me.evaluate(`JSON.stringify([...document.querySelectorAll('[data-slot=agility-canvas] [data-block-id]')][1].getBoundingClientRect())`)); await me.clickAt(t.left + 60, t.top + t.height / 2); }
    await me.wait(600); await see('on to the text');
    await me.type('Rent a boat for an hour or a day.', 15); for (let i = 0; i < 4; i++) { await me.wait(180); await see(`while writing ${i}`); }
    await me.key('Escape'); await me.wait(700); await see('closed again');
  },
  passed: async (me, hand, see) => {
    await me.click('Check page', { role: 'button' });
    for (let i = 0; i < 50; i++) { await me.wait(1000); if (!/^(Not checked yet|Checking)/.test(await me.evaluate(`document.querySelector('#proof-state').textContent`))) break; }
    await me.evaluate('scrollTo(0, 0)'); await me.wait(300); await see('after the check');
    await me.log(`PROOF ${await me.evaluate(`document.querySelector('#proof-status').innerText`)}`);
  },
};
const wanted = (process.env.STORIES ?? 'rest,writing').split(',');
try {
  for (const width of widths.split(',').map(Number)) {
    // At a desk Chrome says it has a mouse, on a phone none.
    const desk = width >= 600; pid = await chrome.startChrome(port, { mouse: desk });
    for (const edition of editions.split(',')) for (const scheme of schemes.split(',')) for (const name of wanted) {
      const dir = edition === 'before' ? BEFORE : TREE;
      const server = await (await own(dir, 'scripts/dev.mjs')).startDevServer(4187, undefined, undefined, undefined, name === 'blank' ? (await own(dir, 'src/model/new-page.js')).createNewPage : undefined);
      if (name.startsWith('front')) await fill(server.url, FRONT()); else if (!name.startsWith('blank')) await fill(server.url);
      const me = await author({ port, url: server.url, out, name: `${edition}-${width}-${scheme}-${name}`, width, files: {} });
      const see = async (words) => { if (!/while writing|after the press/.test(words)) await me.wait(700); await me.see(words); await me.log(`FACTS ${await me.evaluate(FACTS)}`); };
      try {
        await me.tab.send('Emulation.setEmulatedMedia', { features: [
          { name: 'prefers-color-scheme', value: scheme }, ...process.env.FORCED ? [{ name: 'forced-colors', value: 'active' }] : []] });
        if (process.env.LARGE) await me.tab.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
        // A tab in front has its caret drawn. The help about keys is only the first time: most pictures are of a later one.
        await me.tab.send('Emulation.setFocusEmulationEnabled', { enabled: true });
        await me.open('/');
        // A new page as a phone opens it: the finger is there from the start.
        if (!desk) await me.tab.send('Emulation.setTouchEmulationEnabled', { enabled: true });
        if (name === 'first') { await me.evaluate('localStorage.clear()'); await me.open('/'); }
        if (name !== 'first' && edition !== 'before') { await me.evaluate("localStorage.setItem('agility.writing-help', '1')"); await me.open('/'); }
        await me.wait(500);
        if (name !== 'wanted' && desk) await me.mouse('mouseMoved', 1300, 600);
        await stories[name](me, hands(me), see, desk);
      } catch (error) { bad++; await me.log(`STOPPED: ${error.stack}`); await me.see('stopped').catch(() => {}); }
      await me.tab.send('Page.navigate', { url: 'about:blank' }).catch(() => {});
      await me.close();
      await Promise.race([server.close(), new Promise((r) => setTimeout(r, 3000))]);
    }
    await chrome.stopOwnedChrome(port, pid); pid = undefined;
  }
  writeFileSync(`${out}/done.txt`, `${bad} stopped\n`);
} catch (error) { console.log(error.stack); bad++; }
await end(bad ? 1 : 0);
