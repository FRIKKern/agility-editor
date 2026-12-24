// For a measurement, never merged. What a page does with its scrolling and its focus while a test presses: put into
// each page before its own code runs, and written to $PRESS_LOG when the test lets go of its tab.
import { appendFileSync } from 'node:fs';

/** Runs in the page. */
function record() {
  if (window.top !== window) return;
  const page = /** @type {any} */ (window), t0 = performance.now();
  const calls = [], events = [], jumps = [], misses = [];
  const keep = (list, most, row) => { list.push(row); if (list.length > most) list.shift(); };
  const ms = () => Math.round((performance.now() - t0) * 10) / 10;
  const px = (n) => Math.round(n * 10) / 10;
  const tag = (one) => {
    if (one === window) return 'window';
    if (one === document) return 'page';
    if (!one?.localName) return 'nothing';
    const id = one.id && `#${one.id}`, { slot, blockId } = one.dataset ?? {};
    const label = one.getAttribute('aria-label') ?? one.getAttribute('value') ?? one.getAttribute('name');
    return `${one.localName}${id}${slot ? `[${slot}]` : ''}${blockId ? `(${blockId})` : ''}${label ? `"${label}"` : ''}`
      .slice(0, 110);
  };
  const box = (one) => {
    const r = one?.getBoundingClientRect();
    return r ? [r.left, r.top, r.width, r.height].map(px).join() : 'none';
  };
  const APPLY = '.inspector ui-button[aria-label=Apply] [data-slot=button]';
  const panel = () => {
    const one = document.querySelector('.inspector');
    return one && { box: box(one), high: one.clientHeight, scrolled: px(one.scrollTop), of: one.scrollHeight,
      marks: [...one.attributes].map(({ name }) => name).filter((name) => name.startsWith('data-')).join(' '),
      row: box(one.querySelector('[data-slot=agility-block-actions]')), apply: box(document.querySelector(APPLY)) };
  };
  const TERMINAL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]';
  /** More: whether it says it is open, and whether what is in it is drawn. */
  const more = () => {
    const one = document.querySelector('#more ui-popover-content'), item = document.querySelector(TERMINAL);
    const host = /** @type {any} */ (one?.closest('ui-popover'));
    return { open: host?.open, marks: one && [...one.attributes].map(({ name }) => name).join(' '),
      drawn: one?.checkVisibility(), opacity: one && getComputedStyle(one).opacity, box: box(one),
      holdsTerminal: one?.contains(item), terminal: item && { drawn: item.checkVisibility(),
        seen: item.checkVisibility({ visibilityProperty: true, opacityProperty: true }), box: box(item) } };
  };
  // The page's own files that led here, nearest first. A call from a test has none.
  const from = () => [...(new Error().stack ?? '').matchAll(/([\w.-]+\.m?js)(?:\?[^:)]*)?:(\d+):\d+/g)].slice(0, 5)
    .map(([, file, line]) => `${file}:${line}`).join(' < ') || 'the test';
  const wrap = (proto, name) => {
    const real = proto[name];
    if (!real) return;
    proto[name] = function (...args) {
      const own = this === window || !this?.localName ? null : this;
      const y = scrollY, top = own?.scrollTop, had = document.activeElement, at = ms();
      const out = real.apply(this, args);
      const took = name === 'focus' ? document.activeElement === this : undefined;
      const row = { ms: at, call: name, on: tag(this ?? window), args: JSON.stringify(args[0]), y: [px(y), px(scrollY)],
        ...(own && own.scrollTop !== top && { inner: [px(top), px(own.scrollTop)] }),
        ...(name === 'focus' && { had: tag(had), took, ...(!took && { more: more() }) }), from: from() };
      keep(calls, 20, row);
      if (y !== scrollY && row.from !== 'the test') keep(jumps, 40, row);
      return out;
    };
  };
  for (const name of ['scrollTo', 'scrollBy', 'scroll']) { wrap(window, name); wrap(Element.prototype, name); }
  wrap(Element.prototype, 'scrollIntoView');
  wrap(HTMLElement.prototype, 'focus');
  const note = (what, more) => keep(events, 60, { ms: ms(), what, y: px(scrollY), ...more });
  addEventListener('scroll', ({ target }) => note('scrolled', target === document ? {}
    : { on: tag(target), top: px(/** @type {Element} */ (target).scrollTop) }), true);
  for (const type of ['focusin', 'focusout']) addEventListener(type, (/** @type {any} */ event) =>
    note(type, { on: tag(event.target), other: tag(event.relatedTarget) }), true);
  for (const type of ['pointerdown', 'click']) addEventListener(type, (event) => {
    note(type, { on: tag(event.target), panel: panel() });
    if (type === 'click') requestAnimationFrame(() => requestAnimationFrame(() =>
      note('two frames after the click', { focus: tag(document.activeElement), panel: panel() })));
  }, true);
  for (const type of ['keydown', 'wheel']) addEventListener(type, () => note(type), { capture: true, passive: true });
  new MutationObserver((all) => {
    for (const { target, attributeName: name } of all) {
      const node = /** @type {Element} */ (target);
      if (node.closest('#more')) note(`More: ${name} ${node.hasAttribute(name) ? 'on' : 'off'}`,
        { on: tag(node), focus: tag(document.activeElement) });
      else if (node.localName === 'header' || node.matches('.top')) note(`row: ${name} ${node.getAttribute(name)}`);
    }
  }).observe(document, { subtree: true, 
    attributeFilter: ['data-open', 'data-closed', 'data-starting-style', 'data-ending-style', 'hidden', 'data-next'] });
  addEventListener('DOMContentLoaded', () => {
    const one = document.querySelector('.inspector');
    if (one) new ResizeObserver(() => note('panel sized', { panel: panel() })).observe(one);
  });
  const look = (selector) => {
    const one = document.querySelector(selector), r = one?.getBoundingClientRect();
    return { of: selector, box: box(one), drawn: !!one?.checkVisibility({ visibilityProperty: true }),
      over: r ? tag(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) : 'nothing' };
  };
  page.pressMissed = (selector, attempt) =>
    keep(misses, 5, { ms: ms(), attempt, y: px(scrollY), ...look(selector) });
  page.pressNote = (what) => note(what, { more: more(), focus: tag(document.activeElement) });
  page.pressLook = look;
  page.pressLog = () => ({ address: location.pathname, now: ms(), window: [innerWidth, innerHeight, px(scrollY)],
    focus: tag(document.activeElement), more: more(), panel: panel(),
    see: look('bp-agility [data-block-id="p-see"]'), apply: look(APPLY),
    terminal: look(TERMINAL),
    misses, jumps, calls, events });
}

export const RECORD = `(${record})()`;

/** @param {object} row */
export const write = (row) => {
  if (process.env.PRESS_LOG) appendFileSync(process.env.PRESS_LOG, `${JSON.stringify(row)}\n`);
};

/** What the page says of itself, written down. @param {(expression: string) => Promise<any>} evaluate */
export const letGo = (evaluate) => evaluate('window.pressLog?.() ?? null')
  .then((page) => write({ page }), (error) => write({ page: null, why: error.message }));
