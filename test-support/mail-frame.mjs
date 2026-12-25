import { reach } from './chrome-env.mjs';
import { until } from './dev-editor-tab.mjs';

// The email a preview shows lives in a sandboxed frame. Tests read it from the frame's srcdoc, parsed inert (nothing
// in it loads or runs): the body holds the checked mail table, one <td> per block.

/** @param {Element} region a preview region or panel @returns {HTMLElement} */
export function mailBody(region) {
  const frame = region.querySelector('[data-slot=agility-mail-content] iframe');
  const { DOMParser } = /** @type {any} */ (region.ownerDocument.defaultView);
  return new DOMParser().parseFromString(frame?.getAttribute('srcdoc') ?? '', 'text/html').body;
}

/** The same body, as an expression a Chrome page evaluates. @param {string} [scope] the region's selector */
export const mailBodyIn = (scope = '#mail-preview') => 'new DOMParser().parseFromString(document.querySelector('
  + `${JSON.stringify(`${scope} [data-slot=agility-mail-content] iframe`)})?.getAttribute('srcdoc') ?? '',`
  + ` 'text/html').body`;

/** Each part of each block the email draws, in order: its words, or `img: <alt>` for a picture.
 * @param {Element} region */
export const mailLines = (region) => [...mailBody(region).querySelectorAll('td > :not(span)')]
  .map((node) => node.localName === 'img' ? `img: ${node.getAttribute('alt')}` : node.textContent ?? '');

/** An expression that resolves to a same-origin copy of the frame's document, laid out at the frame's width, so a
 * Chrome test can measure how the email renders (the sandboxed frame itself is closed to the page), or to null.
 * @param {string} [scope] the region's selector */
export const mailCopyIn = (scope = '#mail-preview') => `(async () => {
  const frame = document.querySelector(${JSON.stringify(`${scope} [data-slot=agility-mail-content] iframe`)});
  if (!frame?.getAttribute('srcdoc') || frame.closest('[hidden]')) return null;
  document.querySelector('iframe[data-mail-copy]')?.remove();
  const copy = Object.assign(document.createElement('iframe'), { srcdoc: frame.getAttribute('srcdoc') });
  copy.dataset.mailCopy = '';
  copy.style.cssText = 'position: absolute; inset: 0 auto auto 0; border: 0; visibility: hidden; height: 720px; '
    + 'width: ' + frame.style.width;
  const loaded = new Promise((done) => copy.addEventListener('load', done, { once: true }));
  document.body.append(copy);
  await loaded;
  return copy.contentDocument;
})()`;

/** Evaluate `expression` inside the one email frame on Chrome's DevTools `port`. The sandbox runs the frame in a
 * process of its own, so it is its own DevTools target: what it loaded, and how, can be read there. */
export async function inMailFrame(/** @type {number} */ port, /** @type {string} */ expression) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const frames = targets.filter(({ type, url }) => type === 'iframe' && url.split('#')[0] === 'about:srcdoc');
  if (frames.length !== 1) throw new Error(`${frames.length} email frames`);
  const socket = new WebSocket(frames[0].webSocketDebuggerUrl);
  try {
    await new Promise((done, reject) => Object.assign(socket, { onopen: done, onerror: reject }));
    const reply = await new Promise((done) => {
      socket.onmessage = (message) => done(JSON.parse(String(message.data)));
      socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    });
    return reply.result.result.value;
  } finally { socket.close(); }
}

/** An expression: whether the control is on screen, enabled, still, and the topmost thing where it would be pressed.
 * @param {string} selector @param {'center' | 'nearest'} [block] */
const pressable = (selector, block = 'center') => `(async () => {
  const find = () => document.querySelector(${JSON.stringify(selector)}), button = find();
  const enabled = () => button?.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    && !button.closest(':disabled, [disabled], [data-disabled], [aria-disabled=true]');
  if (!enabled()) return false;
  button.scrollIntoView({ block: '${block}' });
  const before = button.getBoundingClientRect();
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  if (!enabled() || button !== find()) return false;
  const { x, y, width, height } = button.getBoundingClientRect();
  return width > 0 && height > 0 && x === before.x && y === before.y
    && width === before.width && height === before.height
    && button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
})()`;

/** Waits for a mail toggle to accept a pointer press and reach the requested state.
 * @param {Parameters<typeof pointerClick>[0]} tab @param {string} selector @param {boolean} pressed */
export async function pressMailToggle(tab, selector, pressed) {
  const { evaluate } = tab;
  const target = `document.querySelector(${JSON.stringify(selector)})`;
  const hasExpectedState = `${target}?.getAttribute('aria-pressed') === '${pressed}'`;
  const ready = pressable(selector);
  let retryAfter = 0;
  await until(async () => {
    if (await evaluate(hasExpectedState)) return true;
    if (performance.now() < retryAfter || !await evaluate(ready)) return false;
    if (await evaluate(hasExpectedState)) return true;
    await pointerClick(tab, selector);
    // Give a delivered press time to update the toggle before trying again.
    retryAfter = performance.now() + 1000;
    return false;
  }, `${selector} to have aria-pressed="${pressed}"`);
}

/** Clicks `selector` with the pointer and checks that the press reached it. Right after a scroll, Chrome can route a
 * press by the layout it drew before, so a press on a button just above the email lands in the sandboxed email frame
 * that used to be there. The page's own hit test (`elementFromPoint`) and even `:hover` already show the button, so
 * only the button's own pointerdown proves the press. A missed press is released and tried again on a later frame;
 * the email frame ignores it (its sandbox allows no scripts, forms or popups).
 * It presses only what has stood still for two frames and is what the page has at that point: a press beside it would
 * do something else there. What stays covered, moving or out of the window for 8 s fails, and the error says which.
 * @param {{ send: (method: string, params?: object) => Promise<any>,
 *   evaluate: (expression: string) => Promise<any> }} tab
 * @param {string} selector */
export async function pointerClick({ send, evaluate }, selector) {
  const target = `document.querySelector(${JSON.stringify(selector)})`;
  await reach(evaluate, selector);
  const place = `(async () => {
    const node = ${target};
    if (!node) return 'is not in the page';
    const box = () => { const { x, y, width, height } = node.getBoundingClientRect(); return [x, y, width, height]; };
    const was = box();
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const now = box(), x = now[0] + now[2] / 2, y = now[1] + now[3] / 2;
    if (String(now) !== String(was)) return 'was still moving, from ' + was + ' to ' + now;
    const top = document.elementFromPoint(x, y);
    if (!top) return 'is out of the window, at ' + now;
    if (!node.contains(top)) return 'is under ' + top.outerHTML?.split('>')[0] + '>';
    node.addEventListener('pointerdown', () => { node.dataset.pressHit = ''; }, { once: true });
    return [x, y];
  })()`;
  const end = performance.now() + 8000;
  for (let attempt = 0; attempt < 30;) {
    const at = await evaluate(place);
    if (typeof at === 'string') {
      if (performance.now() < end) continue;
      throw new Error(`No press reached ${selector}: it ${at}`);
    }
    const [x, y] = at;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    const hit = await evaluate(`(() => { const node = ${target}, hit = 'pressHit' in node.dataset;
      delete node.dataset.pressHit; return hit; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    if (hit) return attempt;
    attempt++;
    await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))');
  }
  throw new Error(`No press reached ${selector}`);
}

/** Switches the editor to a surface, with a press that is known to reach the control. Right after Show or Tab has
 * scrolled the page, a press sent to where the control was measured can land beside it, and the surface then never
 * changes. A control that is hidden or has something over it is not pressed: a reader could not press it either.
 * @param {Parameters<typeof pointerClick>[0]} tab @param {string} value web, email or tui */
export async function pressSurface(tab, value) {
  const item = `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
  await reach(tab.evaluate, item);
  await until(() => tab.evaluate(pressable(item, 'nearest')), `${item} to be visible with nothing over it`);
  await pointerClick(tab, item);
}

/** Opens the full-size Email dialog once its trigger can take a pointer press.
 * @param {Parameters<typeof pointerClick>[0]} tab @param {string} [scope] */
export async function openFullSizeEmail(tab, scope = 'body') {
  const { evaluate } = tab;
  const trigger = `${scope} ui-button[aria-label="Open at 100%"] button`;
  const frame = `${scope} [data-slot=agility-mail-full-size] iframe`;
  const visible = `document.querySelector(${JSON.stringify(frame)})?.checkVisibility()`;
  const ready = `(async () => {
    const button = document.querySelector(${JSON.stringify(trigger)});
    const enabled = () => button?.checkVisibility() && !button.matches(':disabled')
      && button.closest('ui-dialog')?.open === false;
    if (!enabled()) return false;
    button.scrollIntoView({ block: 'center' });
    const before = button.getBoundingClientRect();
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    if (!enabled()) return false;
    const { x, y, width, height } = button.getBoundingClientRect();
    return x === before.x && y === before.y && width === before.width && height === before.height
      && button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  })()`;
  let retryAfter = 0;
  await until(async () => {
    if (await evaluate(visible)) return true;
    if (performance.now() < retryAfter || !await evaluate(ready)) return false;
    await pointerClick(tab, trigger);
    // Give the dialog's frame time to mount before another press.
    retryAfter = performance.now() + 1000;
    return false;
  }, 'the full-size Email dialog');
}
