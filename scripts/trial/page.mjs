// The page the trial is run on, and what is read in it. Nothing here asks the editor's own code: where a letter stands
// is measured again, and what is selected is read from the highlight and the text box that the browser draws.

const words = {
  title: 'Mornings at the bathhouse',
  long: 'The water comes from the harbour and is warmed by the old engine. Take a wooden bucket from the shelf.',
  one: 'Most of them have come here every morning for many years.',
  two: 'When the bell rings at nine, the warden makes coffee for whoever wants it.',
  head: 'What to bring with you',
  three: 'Bring a towel, warm socks and some money for the meter.',
  four: 'We mop the floors when the last member has gone home.',
  last: 'The doors close at nine.',
};
/** The words of each text, in the order they stand. */
export const WORDS = /** @type {Record<string, string>} */ (words);
export const PHOTO = '/media/trial-pier.svg';
const blocks = Object.entries(words).map(([id, text]) => id === 'title'
  ? { id, type: 'heading', level: 1, heading: text } : id === 'head'
    ? { id, type: 'heading', level: 2, heading: text } : { id, type: 'paragraph', text });
blocks.splice(6, 0, /** @type {any} */ ({ id: 'photo', type: 'figure', src: PHOTO, alt: 'A pier' }));

/** Puts the page in the dev server's draft, as it was. @param {string} origin */
export async function seed(origin) {
  const url = new URL('/api/draft', origin), draft = /** @type {any} */ (await (await fetch(url)).json());
  draft.section.blocks = blocks;
  const places = (/** @type {number} */ from, /** @type {number} */ to) => Object.fromEntries(
    blocks.map(({ id }, i) => [id, { area: [i + 1, from, i + 2, to] }]));
  draft.section.layout.frames.wide.places = places(5, 21);
  draft.section.layout.frames.compact.places = places(1, 9);
  const { status } = await fetch(url, { method: 'PUT', body: JSON.stringify(draft) });
  if (status !== 200) throw new Error(`the page was not taken: ${status}`);
}

/** The words of each text in the draft the server holds. @param {string} origin */
export async function stored(origin) {
  const { section } = /** @type {any} */ (await (await fetch(new URL('/api/draft', origin))).json());
  return Object.fromEntries(section.blocks.filter((/** @type {any} */ { type }) => type !== 'figure')
    .map((/** @type {any} */ { id, heading, text }) => [id, heading ?? text]));
}

/** Whether the editor is there, with its type and pictures. */
export const READY = `const w = document.querySelector('iframe#app')?.contentWindow ?? window, d = w.document;
  return d.readyState === 'complete' && d.querySelector('bp-agility')?.readOnly === false
    && !!d.querySelector('[data-slot=agility-canvas] [data-block-id=last]') && d.fonts.status === 'loaded'
    && [...d.images].every((image) => image.complete);`;

/** What cases.mjs calls as `trial.…` in the page. In an inner frame, for a mouse let go outside it, places are still
 * those of the whole window. */
export const KIT = `window.trial = (() => {
  const frame = document.querySelector('iframe#app'), w = frame ? frame.contentWindow : window, d = w.document;
  const off = () => { const r = frame?.getBoundingClientRect(); return { x: r ? r.left : 0, y: r ? r.top : 0 }; };
  const node = (id) => d.querySelector('[data-slot=agility-canvas] [data-block-id="' + id + '"]');
  const box = () => d.querySelector('[data-slot=agility-text]');
  const marks = () => [...(w.CSS.highlights?.get('agility-across') ?? [])];
  const letters = (id, use) => {
    const open = node(id).querySelector('textarea');
    if (!open) return use(node(id).firstElementChild.firstChild, 0, 0);
    const css = w.getComputedStyle(open), r = open.getBoundingClientRect(), copy = d.createElement('div');
    for (const key of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontKerning',
      'fontFeatureSettings', 'fontVariationSettings', 'fontOpticalSizing', 'letterSpacing', 'wordSpacing',
      'lineHeight', 'textAlign', 'textRendering', 'direction']) copy.style[key] = css[key];
    copy.style.cssText += ';position:fixed;visibility:hidden;margin:0;padding:0;white-space:pre-wrap;'
      + 'overflow-wrap:break-word;text-wrap:wrap;left:0;top:0;width:' + r.width + 'px';
    copy.textContent = open.value;
    d.body.append(copy);
    const to = copy.getBoundingClientRect();
    try { return use(copy.firstChild, r.left - to.left, r.top - to.top); } finally { copy.remove(); }
  };
  const rectOf = (text, i) => { const range = d.createRange(); range.setStart(text, i); range.setEnd(text, i + 1);
    return range.getClientRects()[0]; };
  const room = () => { const panel = d.querySelector('.inspector')?.getBoundingClientRect();
    const under = panel && panel.height && panel.left < w.innerWidth / 2;
    return under ? Math.min(panel.top, w.innerHeight) : w.innerHeight; };
  const log = [], times = [];
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) w.addEventListener(type, (ev) => {
    const began = w.performance.now(), { x, y } = off();
    log.push({ type, x: ev.clientX + x, y: ev.clientY + y, buttons: ev.buttons });
    if (type === 'pointermove') w.requestAnimationFrame(() => { if (marks().length) w.setTimeout(() =>
      times.push(w.performance.now() - began)); });
  }, true);
  return {
    center: (a, b) => { const all = [a, b].map((id) => node(id).getBoundingClientRect());
      const top = Math.min(...all.map((r) => r.top)), end = Math.max(...all.map((r) => r.bottom));
      w.scrollBy({ top: (top + end) / 2 - (room() + 90) / 2, behavior: 'instant' }); },
    spot: (id, at, right) => letters(id, (text, dx, dy) => {
      const r = rectOf(text, at), { x, y } = off(), top = rectOf(text, 0).top;
      let end = at;
      while (end + 1 < text.length && Math.abs((rectOf(text, end + 1)?.top ?? r.top) - r.top) < 4) end++;
      return { x: r.left + r.width * (right ? 0.75 : 0.25) + dx + x, y: (r.top + r.bottom) / 2 + dy + y,
        row: r.top - top > 4 ? 2 : 1, lineEnd: text.data.slice(0, end + 1).trimEnd().length,
        width: w.innerWidth + x, seen: r.top + dy > 0 && r.bottom + dy < room() }; }),
    points: () => { const out = [], { x, y } = off();
      for (const at of d.querySelectorAll('[data-slot=agility-canvas] [data-block-id]')) {
        const id = at.dataset.blockId;
        if (id === 'photo') continue;
        letters(id, (text, dx, dy) => { for (let i = 0; i < text.length; i++) {
          const r = text.data[i].trim() && rectOf(text, i);
          if (r && r.width > 3 && r.top + dy > 90 && r.bottom + dy < room() - 4)
            out.push([id, i, r.left + r.width / 2 + dx + x, r.top + 3 + dy + y]); } });
      }
      return { out, width: window.innerWidth }; },
    state: () => { const open = box(), s = d.getSelection();
      const seen = !!open && w.getComputedStyle(open).opacity !== '0';
      return { id: open?.closest('[data-block-id]').dataset.blockId ?? null, words: open?.value ?? null,
        from: open?.selectionStart, to: open?.selectionEnd, focus: !!open && d.activeElement === open,
        whole: !open || open.scrollHeight <= open.clientHeight + 1,
        own: (seen && open.selectionStart !== open.selectionEnd)
          || (!s.isCollapsed && s.anchorNode?.nodeType === 3),
        across: marks().map((range) => { const at = range.startContainer, text = at.nodeType === 3;
          const from = text ? range.startOffset : 0;
          return [(text ? at.parentElement : at).closest('[data-block-id]')?.dataset.blockId, from,
            from + range.toString().length]; }) }; },
    lengthen: () => { d.documentElement.style.paddingBottom = '900px'; },
    scroll: (by) => { const was = w.scrollY; w.scrollBy({ top: by, behavior: 'instant' }); return w.scrollY - was; },
    log: () => ({ log: log.splice(0), times: times.splice(0) }),
    native: (a, from, b, to) => { const css = d.createElement('style');
      css.textContent = '* { user-select: text !important; -webkit-user-select: text !important }';
      d.head.append(css);
      const text = (id) => node(id).firstElementChild.firstChild;
      d.getSelection().setBaseAndExtent(text(a), from, text(b), to); },
  };
})(); return true;`;

/** `press` and `to`: a text and a word in it. A press is before its first letter; the pointer goes past its last
 * letter on the way down, and before its first on the way up. `via`: there first, and then back.
 * @typedef {{ name: string, press: string[], to: string[], moves?: number, wait?: number, via?: string[],
 *   type?: string, out?: boolean, row?: number, roll?: string }} Case `roll`: the pointer stops at the height of this
 *   text, and the page is scrolled until `to` is under it. */
/** @type {Case[]} */
export const CASES = [
  { name: 'down over two paragraphs', press: ['long', 'harbour'], to: ['two', 'nine'] },
  { name: 'up over two', press: ['two', 'warden'], to: ['long', 'harbour'] },
  { name: 'out and back', press: ['one', 'them'], to: ['one', 'morning'], via: ['two', 'nine'] },
  { name: 'over a heading', press: ['two', 'bell'], to: ['three', 'warm'] },
  { name: 'past a picture', press: ['three', 'towel'], to: ['four', 'mop'] },
  { name: 'fast, two moves', press: ['long', 'harbour'], to: ['two', 'nine'], moves: 2, wait: 0 },
  { name: 'slow, twenty moves', press: ['long', 'harbour'], to: ['two', 'nine'], moves: 20, wait: 50 },
  { name: 'typed just before', press: ['one', 'them'], to: ['two', 'nine'], type: 'dearly ' },
  { name: 'pressed in the second row', press: ['long', 'wooden'], to: ['one', 'here'], row: 2 },
  { name: 'released outside the page', press: ['one', 'them'], to: ['two', 'nine'], out: true },
  { name: 'the page scrolls under it', press: ['long', 'harbour'], to: ['three', 'warm'], roll: 'one' },
];
