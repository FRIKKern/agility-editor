// An ordinary page that somebody else has made, with the editor in the middle of it, built from what docs/SDK.md and
// docs/SEAMS.md tell a developer. How it saves, and what else it does, stands in its address.
import { createServer } from 'node:http';
import { editorAssets } from '../scripts/lib/sdk-assets.mjs';
import { breaksIn, rewritten } from './text-owner-front.mjs';

/** How the page saves. `each`: `save()` after every change. `second`: a second after the last change. `readonly` and
 * `saving` hold <bp-agility> themselves, and mark it while they save. `acceptor` answers each step (contract 0.2), and
 * `accept` does so with contract 0.1. With `loose` the last paragraph has no place of its own, so it can be deleted. */
export const HOSTS = /** @type {const} */ (['each', 'second', 'readonly', 'saving', 'acceptor', 'accept']);

const SECTION = { type: 'section', id: 's1', blocks: [
  { id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' },
  { id: 'p1', type: 'paragraph', text: 'The lamp stands here.' },
  { id: 'p2', type: 'paragraph', text: 'A drawer holds string.' }],
layout: { mode: 'place', article: true, compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' },
  relations: [], frames: { wide: { cols: 24, ref: true, places: { h1: { area: [1, 5, 3, 21] },
    p1: { area: [3, 5, 5, 21] }, p2: { area: [5, 5, 7, 21] } } } } } };

/** Runs in the page. */
const SCRIPT = `
const asked = new URLSearchParams(location.search), how = asked.get('host'), delay = Number(asked.get('delay'));
/** With hold in the address an answer waits until the test lets it go, or refuses it. */
const answers = window.answers = [];
const held = () => new Promise((done, fail) => {
  answers.push((refuse) => refuse ? fail(Object.assign(new Error('Too long'), { status: 422 })) : done());
});
const fate = asked.get('fate'), back = asked.has('back'), place = document.querySelector('#editor');
const section = ${JSON.stringify(SECTION)}, sleep = (ms) => new Promise((done) => setTimeout(done, ms));
if (asked.has('loose')) delete section.layout.frames.wide.places.p2;
const say = (words) => { document.querySelector('#state').textContent = words; };
const log = window.log = { saves: 0, underway: 0, errors: [], keys: [], submits: 0 };
window.stored = structuredClone(section);
/** The page's own server: it takes a while, and the first save can be refused or get no answer. */
async function put(page) {
  const first = ++log.saves === 1;
  log.underway++;
  try {
    await (asked.has('hold') ? held() : sleep(delay));
    if (first && fate === 'lost') throw new TypeError('Failed to fetch');
    if (first && fate === 'refused') throw Object.assign(new Error('Too long'), { status: 422 });
    if (page) window.stored = structuredClone(page);
    return { rev: 'r' + log.saves, section: structuredClone(page) };
  } finally { log.underway--; }
}
let editor;
if (how === 'each' || how === 'second') {
  const { mountAgilityEditor } = await import('@agility/editor');
  let rev = 'r0', page = { id: 'home', draft: true, rev, updatedAt: null, sections: [section], fields: [], values: {},
    readingOrder: ['h1', 'p1', 'p2'] };
  const app = await mountAgilityEditor(place, { barkpark: { origin: location.origin, workspace: 'w', project: 'p',
    dataset: 'd', id: 'home', token: () => 't', request: async (url, init) => {
      if (init.method !== 'POST') return Response.json({ result: page });
      const { set } = JSON.parse(init.body).mutations[0].patch;
      try { ({ rev } = await put(set.sections?.[0] ?? page.sections[0])); }
      catch (error) {
        if (error.status) return Response.json({ error: { code: 'validation_failed' } }, { status: error.status });
        throw error;
      }
      page = { ...page, ...set, rev, readingOrder: (set.sections ?? page.sections)
        .flatMap((each) => each.blocks.map((block) => block.id)) };
      return Response.json({ results: [{ rev }] });
    } } });
  editor = app.editor;
  let timer;
  const save = async () => {
    try {
      say('Saving…');
      const draft = await app.save();
      say(app.unsaved ? 'Unsaved changes' : 'Saved');
      if (back) {
        editor.section = draft.section ?? draft.sections[0];
        editor.rev = draft.rev;
        editor.values = draft.values;
      }
    } catch (error) {
      say(error.message);
      log.errors.push(error.message);
      if (how === 'second') later();
    }
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(save, 1000); };
  editor.addEventListener('bp-agility:ops', how === 'each' ? save : later);
  window.app = app;
} else {
  await import('@agility/editor/element');
  editor = document.createElement('bp-agility');
  if (how.startsWith('accept')) editor.contract = how === 'accept' ? '0.1' : '0.2';
  editor.section = section;
  editor.rev = 'r0';
  if (how.startsWith('accept')) {
    if (how === 'acceptor') editor.fieldRevs = {};
    editor.acceptor = async () => {
      say('Saving…');
      await put(null).catch((error) => { say(error.message); throw error; });
      say('Saved');
      return { rev: 'r' + log.saves, field_revs: {} };
    };
    editor.addEventListener('bp-agility:ops', () => { window.stored = structuredClone(editor.section); });
  } else {
    let again = false, busy = false;
    const mark = (on) => {
      if (how === 'readonly') editor.readOnly = on;
      else if (on) editor.setAttribute('draft-saving', 'save');
      else editor.removeAttribute('draft-saving');
    };
    const save = async () => {
      if (busy) { again = true; return; }
      busy = true;
      do {
        again = false;
        mark(true);
        say('Saving…');
        try {
          const saved = await put(editor.section);
          if (back && !again) editor.section = saved.section;
          editor.rev = saved.rev;
          say('Saved');
        } catch (error) { say(error.message); log.errors.push(error.message); }
        mark(false);
      } while (again);
      busy = false;
    };
    editor.addEventListener('bp-agility:ops', save);
  }
  place.append(editor);
}
editor.addEventListener('bp-agility:error', ({ detail }) => log.errors.push(detail.code + ': ' + detail.message));
if (asked.has('redraw')) setInterval(() => {
  document.querySelector('aside').innerHTML = '<h2>News</h2><p>' + new Date().toISOString() + '</p>';
  document.querySelector('nav').innerHTML = '<a href="/a">Home</a> <a href="/b">About ' + Date.now() + '</a>';
  document.body.dataset.tick = String(Date.now());
}, 150);
if (asked.has('moves')) window.move = () => { document.querySelector('main').append(place); };
// As a page with shortcuts does it: one letter does something, but not while someone writes.
addEventListener('keydown', (event) => {
  if (event.target.closest('input, textarea, select, [contenteditable]')) return;
  if (['s', '/', 'n'].includes(event.key)) { event.preventDefault(); log.keys.push(event.key); }
});
document.addEventListener('submit', (event) => { event.preventDefault(); log.submits++; });
window.editor = editor;
window.ready = true;
`;

/** @param {ReturnType<typeof editorAssets>} assets @param {URLSearchParams} asked */
function html(assets, asked) {
  const inner = '<div id="editor"></div>', wrap = asked.get('wrap');
  const middle = wrap === 'form' ? `<form action="/sent">${inner}<input name="mail"><button>Send</button></form>`
    : wrap === 'editable' ? `<div contenteditable="true">${inner}</div>` : inner;
  return assets.html(`<!doctype html><html lang="en" data-skin="neutral" data-color-scheme="light"><head>
<meta charset="utf-8"><title>Lighthouse weekly</title><!-- barkui --><style>
* { box-sizing: border-box } body { margin: 0; font: 18px/1.6 Georgia, serif; background: #fdfaf3; color: #222 }
h1, h2 { font-family: Verdana, sans-serif; letter-spacing: -.02em } p { margin: 0 0 1.2em } a { color: #a30 }
textarea { height: 6rem; padding: 1rem; border: 2px solid #ccc; border-radius: 8px }
input { padding: .5rem; font: inherit } header, footer { padding: 2rem } main { max-width: 80rem; margin: auto }
</style></head><body><header><h1>Lighthouse weekly</h1><nav><a href="/a">Home</a> <a href="/b">About</a></nav>
<input id="search" type="search" aria-label="Search"></header><main><h2>This week</h2>
<p>An ordinary page with <a href="/c">links</a>.</p>${middle}<aside><h2>News</h2><p>Nothing yet.</p></aside>
<p id="state" role="status">Ready</p></main><footer><p>Made by somebody else.</p></footer>
<script type="module">${SCRIPT}</script></body></html>`);
}

/** The page, on a port of its own. @param {[string, string, string][]} [breaks] for scripts/text-owner-proof.mjs */
export async function embedHost(breaks = []) {
  const assets = editorAssets();
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return void res.end(html(assets, url.searchParams));
    }
    const asset = assets.read(url.pathname);
    res.writeHead(asset ? 200 : 404, { 'content-type': asset?.type ?? 'text/plain', 'cache-control': 'no-store' });
    const broken = breaksIn(breaks, url.pathname);
    res.end(broken.length ? rewritten(String(asset?.body), broken) : asset?.body ?? '');
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', () => done(undefined)); });
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return { url: `http://127.0.0.1:${port}/`, close() { server.closeAllConnections(); server.close(); } };
}
