// article-check.mjs <tree> <out.txt>: Check page, as the editor runs it, on an ordinary article. One headless Chrome.
import { appendFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [tree, out] = process.argv.slice(2);
const from = (path) => import(pathToFileURL(resolve(tree, path)).href);
const { prove, startDevServer } = await from('scripts/dev.mjs');
const { startPage } = await from('scripts/lib/start-page.mjs');
const { freePort, startChrome, stopOwnedChrome } = await from('scripts/lib/chrome.mjs');
const { measurePage } = await from('judge/browser/measure.mjs');
const { openPage } = await from('judge/browser/cdp.mjs');
const { withAssetBase } = await from('scripts/lib/barkui-serve.mjs');
const { proofIssueList } = await from('src/core/proof-issues.js');
writeFileSync(out, '');
const say = (line) => { console.log(line); appendFileSync(out, `${line}\n`); };

const section = startPage(), figure = section.blocks.find((b) => b.type === 'figure');
const words = 'The first boats go out at eight, when the fog still lies on the water and the landing is quiet.';
const blocks = [
  { id: 'title', type: 'heading', level: 1, heading: 'A quiet day on the river' },
  { id: 'intro', type: 'paragraph', text: 'Rent a boat for an hour or a day. We open when the ice is gone.' },
  { ...figure, id: 'picture', caption: 'The river by the landing, a little after seven.' },
  { id: 'body', type: 'paragraph', text: words },
  ...[['Åpning og går i gang', 2], ['Façade, Ågot and gypsy jug', 3], ['Opening hours', 4], ['Getting here', 5],
    ['Good to know', 6]].flatMap(([heading, level]) => [{ id: `h${level}`, type: 'heading', level, heading },
    { id: `p${level}`, type: 'paragraph', text: words }]),
  { id: 'list', type: 'list', items: ['Bring a warm jacket', 'Buy the ticket on board', 'The last boat goes at nine'] },
  { id: 'number', type: 'callout', tone: 'metric', title: '1,240 kg', text: 'of fish by the landing' },
  { id: 'note', type: 'callout', title: 'Good to bring', text: 'Something warm to drink.' },
  { id: 'quote', type: 'quote', text: 'You get to know the bends quickly.', attribution: 'A guest' },
  { id: 'action', type: 'action', label: 'Book a boat', href: '#' },
];
section.blocks = blocks;
for (const [name, left, right] of [['wide', 5, 21], ['compact', 1, 9]]) {
  section.layout.frames[name].places = Object.fromEntries(blocks.map(({ id }, i) =>
    [id, { area: [i + 1, left, i + 2, right] }]));
}

const port = await freePort(), dir = await mkdtemp(join(tmpdir(), 'cut-off-'));
let pid, server, wrong = 0;
try {
  server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
  pid = await startChrome(port);
  const origin = new URL(server.url).origin;
  const put = await fetch(`${origin}/api/draft`, { method: 'PUT', body: JSON.stringify({ section }) });
  if (!put.ok) throw new Error(`the article wasn't saved: ${put.status} ${(await put.text()).slice(0, 300)}`);
  const answer = await (await fetch(`${origin}/api/proof`, { method: 'POST' })).json();
  if (!answer.bundle) throw new Error(`Check page didn't answer: ${JSON.stringify(answer).slice(0, 400)}`);
  const { bundle, findings } = answer, red = bundle.laws.filter(({ status }) => status !== 'pass');
  say(`Check page: ${bundle.status}`);
  for (const { id, measured } of red) say(`  law ${id}: ${measured}`);
  for (const { text } of proofIssueList(red, findings, section.blocks)) say(`  says: ${text}`);
  if (bundle.status !== 'pass') wrong = 1;

  const live = withAssetBase(await (await fetch(`${origin}/live`)).text(), origin), file = join(dir, 'live.html');
  await writeFile(file, live);
  const page = await openPage(port);
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.send('Page.navigate', { url: pathToFileURL(file).href });
  let seen;
  for (let i = 0; i < 100 && !seen; i++) {
    seen = await page.evaluate(`(async () => { if (document.readyState !== 'complete') return null; await document.fonts.ready;
      const pen = document.createElement('canvas').getContext('2d');
      const tall = (font) => { pen.font = '100px ' + font; const m = pen.measureText('A');
        return Math.round(m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) / 100; };
      return { iowan: tall("'Iowan Old Style', monospace"), none: tall('monospace'),
        rows: [...document.querySelectorAll('[data-block]')].map((el) => [el.dataset.block,
          el.scrollHeight - el.clientHeight, getComputedStyle(el).fontFamily.split(',')[0]]) }; })()`).catch(() => null);
    if (!seen) await new Promise((done) => setTimeout(done, 100));
  }
  await page.close();
  if (!seen?.rows.length) throw new Error('/live had no blocks to read');
  say(`Font box, em: Iowan Old Style ${seen.iowan} (monospace ${seen.none}; the same number means it isn't here)`);
  say(`Font: ${seen.rows[0][2]}. Past the box by Chrome's count, px at 1440: ${
    seen.rows.filter(([, over]) => over > 0).map(([id, over]) => `${id} ${over}`).join(', ') || 'none'}`);

  // The opposite fault: the same article with every h2 cut off must say so, at every width.
  const cutFile = join(dir, 'cut.html');
  await writeFile(cutFile, live.replace('</head>', '<style>h2 { height: 0.95em; overflow: hidden; }</style></head>'));
  const cut = await measurePage(cutFile, { port }), widths = [];
  for (const sizes of Object.values(cut.frames)) {
    for (const [w, { boxes }] of Object.entries(sizes)) {
      const h2 = boxes.find((b) => b.block === 'h2');
      if (h2.content_h > h2.h) widths.push(Number(w));
    }
  }
  say(`An h2 that really is cut is caught at: ${widths.join(', ') || 'NO width'}`);
  if (widths.length !== 5) wrong = 1;
} catch (error) {
  say(`FAILED TO RUN: ${error.stack ?? error}`);
  wrong = 2;
} finally {
  await stopOwnedChrome(port, pid);
  await server?.close();
  await rm(dir, { recursive: true, force: true });
}
process.exit(wrong);
