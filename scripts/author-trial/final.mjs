// The creative director's set: the bar, the mark and the note together, at 1440 and 390, light and dark.
import { hands } from './hands.mjs';
const TEXT = ['Two seats, two oars and a basket for lunch.', 'Light, quick and easy to carry over the bank.',
  'For those who have done it before, or want to learn.'];
const NAMES = ['Rowing boats', 'Canoes for two or three', 'Small sails'];
const LONG = 'The water comes from the harbour and is warmed by the old engine before it reaches the pool. ';
function page() {
  const blocks = [], wide = {}, compact = {}; let row = 1;
  const add = (id, block, area) => { blocks.push({ id, ...block }); wide[id] = { area };
    compact[id] = { area: [blocks.length, 1, blocks.length + 1, 9] }; };
  const line = (id, block) => add(id, block, [row, 5, ++row, 21]);
  line('title', { type: 'heading', level: 1, heading: 'A quiet day on the river' });
  line('lead', { type: 'paragraph', text: 'Rent a boat for an hour or a day.' });
  for (let i = 0; i < 3; i++) {
    const c = 5 + [0, 5, 10][i], e = c + [5, 5, 6][i];
    add(`pic${i}`, { type: 'figure', src: '/media/start-shape.png', alt: NAMES[i] }, [row, c, row + 1, e]);
    add(`head${i}`, { type: 'heading', level: 2, heading: NAMES[i] }, [row + 1, c, row + 2, e]);
    add(`text${i}`, { type: 'paragraph', text: TEXT[i] }, [row + 2, c, row + 3, e]);
  }
  row += 3;
  line('h2', { type: 'heading', level: 2, heading: 'Warm water from the harbour and the old engine by the northern pier' });
  for (let i = 0; i < 5; i++) line(`p${i}`, { type: 'paragraph', text: `${i + 1}. ${LONG.repeat(2)}` });
  line('button', { type: 'action', label: 'See prices', href: '/prices' });
  return { blocks, wide, compact };
}
const CANVAS = '[data-slot=agility-canvas]';
export const final = (scheme) => async (me, { url }) => {
  const h = hands(me), see = (what) => me.see(`${scheme}-${what}`), narrow = (await me.evaluate('innerWidth')) < 600;
  const at = new URL('/api/draft', url), draft = await (await fetch(at)).json(), made = page();
  draft.section.blocks = made.blocks;
  draft.section.layout.frames.wide.places = made.wide; draft.section.layout.frames.compact.places = made.compact;
  const put = await fetch(at, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(draft) });
  if (!put.ok) throw new Error(await put.text());
  await me.tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await me.open('/');
  const focus = (id) => me.evaluate(`document.querySelector('${CANVAS} [data-block-id=${id}]').focus()`);
  await see('1-at-rest');
  await me.log(`a mouse: ${await me.evaluate("matchMedia('(hover: hover)').matches")}`);
  if (!narrow) {
    // The faint line under the pointer, and gone after a key.
    const near = await h.eye('Rent a boat', 0);
    await me.mouse('mouseMoved', near.x, near.y); await me.wait(300); await see('2-the-pointer-over-a-block');
    await me.key('Shift'); await me.wait(300); await see('2-the-line-gone-after-a-key');
    await me.mouse('mouseMoved', 5, 880);
  }
  await h.choose('Rent a boat', 0); await see('2-one-line-by-mouse');
  await me.key('Escape'); await me.evaluate('scrollTo(0, 0)');
  await focus('title'); await me.key('ArrowDown'); await see('2-one-by-keyboard');
  // While writing, the hint names the keys that save, or the tap on a phone.
  await focus('lead'); await me.key('Enter'); await me.wait(500); await see('2-while-writing');
  await me.log(`the hint: ${await me.evaluate(`document.querySelector('[data-slot=agility-key-note]')?.dataset.said ?? document.querySelector('[data-slot=agility-said]').innerText`)}`);
  await me.key('Escape'); await me.wait(300);
  await h.choose('Rowing boats', 0);
  const pick = async (ids) => { await me.evaluate(`document.querySelector('bp-agility').select(${JSON.stringify(ids)})`);
    await me.evaluate(`document.querySelector('${CANVAS} [data-block-id=${ids[0]}]').scrollIntoView({ block: 'start' })`);
    await me.wait(300); };
  if (!narrow) { await pick(['pic0', 'pic2']); await see('3-first-and-third-column'); }
  await pick(['pic0', 'head0', 'text0']); await see('3-a-whole-column');
  await me.key('Escape'); await me.evaluate('scrollTo(0, 0)');
  // Down the page: held, then let go.
  const from = await h.choose('2. The water', 0), to = from && await h.eye('4. The water', 0);
  if (from && to) {
    await me.drag([from.left + 30, from.top + 14], [from.left + 34, Math.min(to.y, from.floor - 30)], { held: `${scheme}-4-while-dragging`, steps: 14 });
    await me.wait(500); await see('4-just-after');
  }
  await focus('h2'); await me.key('Alt+ArrowDown'); await me.wait(700); await see('6-the-longest-message');
  await me.evaluate(`(() => { const real = window.fetch; window.refuse = true;
    window.fetch = (at, how) => window.refuse && how?.method === 'PUT' ? Promise.resolve(new Response(
      JSON.stringify({ error: 'The server said no.' }), { status: 500, headers: { 'content-type': 'application/json' } }))
      : real(at, how); })()`);
  await focus('h2'); await me.key('Alt+ArrowDown'); await me.wait(1500); await see('6-a-refused-save');
  await me.evaluate('window.refuse = false'); await me.click('Retry save', { role: 'button' }); await me.wait(900);
  await see('6-saved-after-retry');
  await me.key('Escape'); await me.evaluate('scrollTo(0, 0)');
  await me.click('View', { role: 'button' }); await see('5-view-open');
  await me.click('Your own text'); await me.click('Text 40% longer'); await me.wait(300);
  await me.key('Escape'); await see('5-test-text-on');
  await me.log(`note: ${await me.evaluate(`document.querySelector('[data-slot=agility-said]').innerText`)}`);
};
