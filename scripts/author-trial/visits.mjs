// Can columns that would be narrower than 200 px stand under each other with nothing new stored on the page?
// Two ways, tried on the reader's page by changing only its style sheet, at the widths around the limit.
// A: a page with three columns keeps the phone's layout up to 61.5rem. B: only the row unfolds, between 48em and 61.5rem.
const TEXT = ['Two seats, two oars and a basket for lunch.', 'Light, quick and easy to carry over the bank.',
  'For those who have done it before, or want to learn.'];
const NAMES = ['Rowing boats', 'Canoes for two or three', 'Small sails'];
function page(count) {
  const blocks = [], wide = {}, compact = {}, span = count === 3 ? 6 : 8, left = count === 3 ? 4 : 5;
  const add = (id, block, area) => { blocks.push({ id, ...block }); wide[id] = { area };
    compact[id] = { area: [blocks.length, 1, blocks.length + 1, 9] }; };
  add('title', { type: 'heading', level: 1, heading: 'A quiet day on the river' }, [1, 5, 2, 21]);
  add('lead', { type: 'paragraph', text: 'Rent a boat for an hour or a day.' }, [2, 5, 3, 21]);
  for (let i = 0; i < count; i++) {
    const c = left + span * i;
    add(`pic${i}`, { type: 'figure', src: '/media/start-shape.png', alt: NAMES[i] }, [3, c, 4, c + span]);
    add(`head${i}`, { type: 'heading', level: 2, heading: NAMES[i] }, [4, c, 5, c + span]);
    add(`text${i}`, { type: 'paragraph', text: TEXT[i] }, [5, c, 6, c + span]);
  }
  add('button', { type: 'action', label: 'See prices', href: '/prices' }, [6, 5, 7, 21]);
  return { blocks, wide, compact };
}
/** The wide places with the row unfolded, column by column: worked out from the page, never stored. */
const unfolded = ({ blocks }) => blocks.map((_, i) =>
  `.canvas > :nth-child(${i + 1}){grid-area:${i + 1}/5/${i + 2}/21;z-index:auto}`).join('\n');
const LIMIT = '61.5rem';
const ways = {
  today: (html) => html,
  A: (html) => html.replace(/page \(width < 48em\)/, `page (width < ${LIMIT})`)
    .replace(/page \(width >= 48em\)/, `page (width >= ${LIMIT})`),
  B: (html, made) => html.replace('</style>', `@container page (width >= 48em) and (width < ${LIMIT}) {
.canvas{--agility-cols:24}\n${unfolded(made)}\n}\n</style>`),
};
const READ = `(() => { const box = (id) => document.querySelector('[data-block=' + id + ']').parentElement;
  const inner = (el) => { const css = getComputedStyle(el);
    return el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight); };
  const a = box('pic0').getBoundingClientRect(), b = box('pic1').getBoundingClientRect();
  return JSON.stringify({ beside: Math.abs(a.top - b.top) < 2, column: Math.round(inner(box('pic0')) * 10) / 10,
    order: [...document.querySelectorAll('[data-block]')].sort((x, y) => x.getBoundingClientRect().top
      - y.getBoundingClientRect().top || x.getBoundingClientRect().left - y.getBoundingClientRect().left)
      .map((el) => el.dataset.block).join(' '), sideways: document.documentElement.scrollWidth - innerWidth }); })()`;
export const stories = {
  'the-200-rule': { play: async (me, { url }) => {
    for (const count of [3, 2]) {
      const made = page(count), at = new URL('/api/draft', url), draft = await (await fetch(at)).json();
      draft.section.blocks = made.blocks;
      draft.section.layout.frames.wide.places = made.wide;
      draft.section.layout.frames.compact.places = made.compact;
      const done = await fetch(at, { method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(draft) });
      if (!done.ok) throw new Error(await done.text());
      const html = await (await fetch(new URL('/live', url))).text();
      await me.open('/live');
      const { frameTree } = await me.tab.send('Page.getFrameTree');
      for (const [way, change] of Object.entries(ways)) {
        const next = change(html, made);
        await me.log(`${count} columns, ${way}: the style sheet ${next === html ? 'is as it was' : 'is changed'}`);
        for (const root of [16, 32]) for (const width of [767, 768, 900, 983, 984, 1024, 1440, ...root > 16 ? [1967, 1968] : []]) {
          await me.size(width, 1000);
          await me.tab.send('Page.setDocumentContent', { frameId: frameTree.frame.id,
            html: root > 16 ? next.replace('<html', '<html style="font-size:32px"') : next });
          await me.wait(250);
          await me.log(`  text ${root}, width ${width}: ${await me.evaluate(READ)}`);
          if (root === 16 && count === 3 && [768, 900, 984].includes(width)) await me.see(`${way} ${width}`, { full: true });
        }
      }
      await me.size(1440);
      await me.open('/');
      await me.wait(800);
      await me.evaluate(`document.querySelector('bp-agility').frame = 'compact'`);
      await me.size(900);
      await me.wait(800);
      if (count === 3) await me.see('the editor at 900 with the phone layout', { full: true });
    }
  } },
};
