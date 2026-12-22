// Pages with columns, before and after: does a larger typeface cover other words, and how far off does a drag land?
import { readFileSync } from 'node:fs';
import { hands } from './hands.mjs';

const WIDTHS = [1440, 1024, 768, 390];
const TEXT = ['Two seats, two oars and a basket for lunch.', 'Light, quick and easy to carry over the bank.',
  'For those who have done it before, or want to learn.'];
/** Three clean columns under a title, a lead and a wide picture. The heading in the middle one takes two lines. */
function columns() {
  const names = ['Rowing boats', 'Canoes for two or three', 'Small sails'], blocks = [], wide = {}, compact = {};
  const add = (id, block, area) => { blocks.push({ id, ...block }); wide[id] = { area };
    compact[id] = { area: [blocks.length, 1, blocks.length + 1, 9] }; };
  add('title', { type: 'heading', level: 1, heading: 'A quiet day on the river' }, [1, 5, 2, 21]);
  add('lead', { type: 'paragraph', text: 'Rent a boat for an hour or a day.' }, [2, 5, 3, 21]);
  add('big', { type: 'figure', src: '/media/start-shape.png', alt: 'The river' }, [3, 5, 4, 21]);
  for (const i of [0, 1, 2]) {
    const c = 4 + 6 * i;
    add(`pic${i}`, { type: 'figure', src: '/media/start-shape.png', alt: names[i] }, [4, c, 5, c + 6]);
    add(`head${i}`, { type: 'heading', level: 2, heading: names[i] }, [5, c, 6, c + 6]);
    add(`text${i}`, { type: 'paragraph', text: TEXT[i] }, [6, c, 7, c + 6]);
  }
  add('quote', { type: 'quote', text: 'We forgot the time, and nobody minded.' }, [7, 5, 8, 21]);
  add('button', { type: 'action', label: 'See prices', href: '/prices' }, [8, 5, 9, 21]);
  return { blocks, wide, compact };
}
async function put(url, make) {
  const at = new URL('/api/draft', url), draft = await (await fetch(at)).json();
  make(draft);
  const done = await fetch(at, { method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(draft) });
  if (!done.ok) throw new Error(`refused: ${done.status} ${await done.text()}`);
}
const three = (url) => put(url, ({ section }) => {
  const { blocks, wide, compact } = columns();
  section.blocks = blocks;
  section.layout.frames.wide.places = wide;
  section.layout.frames.compact.places = compact;
});
const trial = (url) => put(url, (draft) => {
  const { section } = JSON.parse(readFileSync(new URL('./landing.json', import.meta.url), 'utf8'));
  draft.section = { ...section, id: draft.section.id };
});
/** Pairs of blocks whose painted words meet. */
const COVERED = `(() => { const words = [];
  const grid = document.querySelector('[data-section] [data-slot=agility-block]')?.parentElement
    ?? document.querySelector('[data-slot=agility-canvas]');
  for (const block of grid.children) { const id = block.querySelector('[data-block]')?.dataset.block;
    const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT), range = document.createRange();
    for (let at = walk.nextNode(); at; at = walk.nextNode()) { if (!at.data.trim()) continue;
      range.selectNodeContents(at);
      for (const r of range.getClientRects()) if (r.width) words.push([id, r.left, r.right, r.top + 2, r.bottom - 2]); }
    for (const img of block.querySelectorAll('img')) { const r = img.getBoundingClientRect();
      words.push([id + ' (picture)', r.left, r.right, r.top + 2, r.bottom - 2]); } }
  const out = new Set();
  for (const a of words) for (const b of words) if (a[0].split(' ')[0] < b[0].split(' ')[0] && a[1] < b[2]
    && b[1] < a[2] && a[3] < b[4] && b[3] < a[4]) out.add(a[0] + ' / ' + b[0]);
  return JSON.stringify([[...out], document.documentElement.scrollWidth - innerWidth]); })()`;
const survey = (make) => async (me, { url }) => {
  await make(url);
  for (const width of WIDTHS) {
    await me.size(width);
    await me.open('/live');
    await me.log(`COVERED at ${width}: ${await me.evaluate(COVERED)}`);
    await me.see(`reader ${width}`, { full: true });
  }
  await me.size(1440);
  await me.open('/');
  await me.wait(800);
  await me.see('editor 1440', { full: true });
};
/** The starting page, whose title spans three rows, with its text and picture side by side: the worst case for a drag. */
const start = (url) => put(url, ({ section }) => {
  const { places } = section.layout.frames.wide;
  places.p1.area = [4, 5, 5, 13];
  places.img.area = [4, 13, 5, 21];
  places.a1.area = [5, 5, 6, 21];
  section.blocks.push({ id: 'last', type: 'paragraph', text: 'Come early for the best boats.' });
  places.last = { area: [6, 5, 7, 21] };
  section.layout.frames.compact.places.last = { area: [20, 1, 21, 9] };
});
export const stories = {
  'drags-on-the-starting-page': { play: async (me, { url }) => {
    const { eye, bring } = hands(me);
    for (const [label, dy] of [['Come early', -60], ['Come early', -120], ['Return to', 60], ['Start with', 60]]) {
      await start(url);
      await me.open('/');
      await me.wait(900);
      const from = await bring(label, 0, 300), at = [from.left + 40, from.top + 12];
      await me.drag(at, [at[0], at[1] + dy], { steps: 16 });
      await me.wait(700);
      const to = await eye(label, 0);
      await me.log(`DRAG ${label} by ${dy} px: landed ${Math.round(to.top - from.top)} px from where it was`);
    }
    await me.see('after the last drag', { full: true });
  } },
};
