// What a person does with blocks on the canvas: find one by what it shows, choose it, pull an edge, carry it somewhere.
const eyes = (label, nth) => `(() => { const all = [...document.querySelectorAll('[data-slot=agility-canvas] [data-block-id]')]
  .filter((el) => (el.getAttribute('aria-label') || '').toLowerCase().includes(${JSON.stringify(label.toLowerCase())}));
  const el = all.at(${nth}); if (!el) return null; const r = el.getBoundingClientRect();
  const edge = [...document.querySelectorAll('aside.inspector, .inspector')].map((e) => e.getBoundingClientRect())
    .find((b) => b.height > 80 && b.top < innerHeight && b.top > 200);
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
    x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, floor: edge ? edge.top : innerHeight, count: all.length }; })()`;

export function hands(me) {
  const eye = (label, nth = -1) => me.evaluate(eyes(label, nth));
  /** Scrolls until the block's top stands about `at` px down the window. */
  const bring = async (label, nth = -1, at = 150) => {
    for (let i = 0; i < 20; i++) {
      const b = await eye(label, nth);
      if (!b) { await me.log(`NO SUCH BLOCK: ${label}`); return null; }
      const by = Math.round(b.top - at), from = await me.evaluate('scrollY');
      if (b.top > 60 && b.top < at + 60) return b;
      await me.wheel(Math.max(-600, Math.min(600, by)));
      const went = Math.abs(await me.evaluate('scrollY') - from);
      me.work.scrolled += went;
      if (!went) return eye(label, nth);
    }
    return eye(label, nth);
  };
  const choose = async (label, nth = -1) => {
    const b = await bring(label, nth);
    if (b) await me.clickAt(b.left + Math.min(40, b.width / 4), b.top + Math.min(14, b.height / 3));
    await me.wait(250);
    return b && eye(label, nth);
  };
  /** Pulls the right edge until the block is `width` px wide. */
  const wide = async (label, nth, width, held = '') => {
    let b = await choose(label, nth);
    if (!b) return;
    if (b.y > b.floor - 20) b = await bring(label, nth, Math.max(70, b.floor - 60 - b.height / 2));
    const y = Math.min(b.y, b.floor - 20);
    await me.drag([b.right - 6, y], [b.left + width, y], { held });
    await me.wait(500);
    const now = await eye(label, nth);
    await me.log(`WIDTH ${label} ${nth}: wanted ${Math.round(width)}, got ${now && Math.round(now.width)}`);
    await me.notes(`${label} pulled`);
  };
  /** Carries a block so its corner lands `dx`, `dy` from the corner of another. `side` puts it right of that one. */
  const carry = async (label, nth, to, toNth, { side = false, dx = 0, dy = 0, held = '' } = {}) => {
    let there = await bring(to, toNth, 110);
    const b = await eye(label, nth);
    there = await eye(to, toNth);
    if (!b || !there) return;
    const grab = [Math.min(60, b.width / 3), Math.min(16, b.height / 3)];
    if (b.top + grab[1] > 890) await me.log(`  can't see both ${label} and ${to} at once`);
    await me.drag([b.left + grab[0], b.top + grab[1]],
      [(side ? there.right + 12 : there.left) + dx + grab[0], there.top + dy + grab[1]], { held, steps: 18 });
    await me.wait(600);
    const now = await eye(label, nth), then = await eye(to, toNth);
    await me.log(`CARRIED ${label} ${nth} to ${to} ${toNth}: it stands ${now && then
      ? `${Math.round(now.left - then.left)} px right and ${Math.round(now.top - then.top)} px down of it` : 'nowhere'}`);
    await me.notes(`${label} carried`);
  };
  /** + Block in the panel when it is there, else the one at the top. */
  const add = async (name) => {
    if (!await me.click(await me.where('+ Block after this one') ? '+ Block after this one' : '+ Block')) return;
    await me.wait(250);
    await me.click(name, { role: 'button' });
    await me.wait(800);
  };
  /** A new heading or paragraph with my own words: the sample words must be opened and chosen first. */
  const write = async (name, text) => {
    await add(name);
    if (name !== 'Quote') { await me.key('Enter'); await me.wait(200); }
    await words(text);
    await me.key('Escape');
    await me.wait(300);
  };
  /** Carries it, looks, and tries once more when it did not land where the dashed box was. */
  const place = async (label, to, how = {}) => {
    for (const time of [1, 2, 3]) {
      await carry(label, -1, to, -1, { ...how, held: time === 1 ? how.held ?? '' : '' });
      const a = await eye(label), b = await eye(to);
      if (!a || !b) return;
      const off = [a.left - (how.side ? b.right + 12 : b.left), a.top - b.top - (how.dy ?? 0)].map(Math.round);
      if (Math.abs(off[0]) < 60 && Math.abs(off[1]) < 60) { await me.log(`PLACED ${label} at try ${time}`); return; }
      await me.log(`NOT WHERE I LET GO: ${label} is ${off[0]} px sideways and ${off[1]} px down from it, try ${time}`);
      await me.see(`${label} landed wrong ${time}`);
    }
  };
  /** Chooses several blocks: a click, then Shift and a click on each of the others. */
  const gather = async (...labels) => {
    await choose(labels[0]);
    for (const label of labels.slice(1)) {
      const b = await eye(label);
      if (b) await me.clickAt(b.left + 30, b.top + Math.min(14, b.height / 3), { mods: 8 });
    }
    await me.notes(`gathered ${labels.length}`);
  };
  const words = async (text) => { await me.key('Control+a'); await me.type(text); };
  const picture = async (file, alt) => {
    me.choose(file);
    await me.click('Choose image');
    await me.wait(2000);
    await me.click('Alt text', { role: 'input' });
    await words(alt);
    await me.click('Apply');
    await me.wait(500);
  };
  return { eye, bring, choose, wide, carry, add, words, picture, write, place, gather };
}
