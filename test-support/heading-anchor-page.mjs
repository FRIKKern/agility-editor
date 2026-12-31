// A product page whose "See the specs" Action links to its Specifications heading, for the heading link target tests.
// The page runs through openEditor (dev-editor-tab.mjs), which stops the server, Chrome and the tab in teardown.
import assert from 'node:assert/strict';
import { pressWhenStill } from './chrome-env.mjs';
import { openEditor } from './details.mjs';
import { until } from './dev-editor-tab.mjs';
import { mailBodyIn, pointerClick, pressSurface } from './mail-frame.mjs';

export const LOOKS = /** @type {const} */ ([[390, 'light'], [390, 'dark'], [1280, 'light'], [1280, 'dark']]);
/**
 * The look a one-look test file runs, read from its name, scripts/<test>-<width>-<scheme>.test.mjs; a name that is not
 * one of LOOKS throws. scripts/look-files.test.mjs checks every look has its file.
 * @param {string} url import.meta.url @returns {readonly [number, 'light' | 'dark']}
 */
export function lookOf(url) {
  const name = url.slice(url.lastIndexOf('/') + 1);
  const look = LOOKS.find(([width, scheme]) => name.endsWith(`-${width}-${scheme}.test.mjs`));
  if (!look) throw new Error(`${name} names no look in LOOKS: ${LOOKS.map((l) => l.join('-')).join(', ')}`);
  return look;
}
export const CAPTURES = process.env.AGILITY_HEADING_ANCHOR_CAPTURES;
export const PANEL = '#mail-preview';
export const DIFFERENCES = '[data-slot=agility-surface-differences] li > span';
export const INSPECTOR = '[data-slot=agility-block-inspector]';
export const PICKER = `${INSPECTOR} ui-select[aria-label="Link to a heading"] [data-slot=select-trigger]`;
export const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
export const dead = (/** @type {string} */ href) =>
  `“See the specs” links to ${href}, but no heading on this page has that link target.`;

const words = 'Folds flat, charges over USB-C and keeps a warm, even light on the desk all evening long. ';
/** @param {Record<string, unknown>} [specs] what the Specifications heading carries @param {string} [href] */
export const productBlocks = (specs = {}, href = '#p-specs') => [
  { id: 'p-title', type: 'heading', level: 1, heading: 'Lumen Desk Lamp' },
  { id: 'p-intro', type: 'paragraph', text: 'A warm, glare-free light that dims to a candle and folds flat.' },
  { id: 'p-see', type: 'action', label: 'See the specs', href },
  ...[1, 2, 3].map((n) => ({ id: `p-more-${n}`, type: 'paragraph', text: words.repeat(6) })),
  { id: 'p-specs', type: 'heading', level: 2, heading: 'Specifications', ...specs },
  { id: 'p-list', type: 'paragraph', text: 'Aluminium body. USB-C charging. Five dimming steps.' },
  ...[4, 5, 6].map((n) => ({ id: `p-more-${n}`, type: 'paragraph', text: words.repeat(6) })),
];

/** @param {import('node:test').TestContext} t @param {number} width @param {'light' | 'dark'} scheme
 * @param {Record<string, unknown>} [specs] @param {string} [href] */
export async function openProduct(t, width, scheme, specs, href) {
  const tab = await openEditor(t, width, scheme, (section) => {
    section.blocks = productBlocks(specs, href);
    for (const frame of Object.values(section.layout.frames)) frame.places = {};
  }, CAPTURES);
  const { evaluate } = tab;
  const waitFor = (/** @type {string} */ expression, what = expression) =>
    until(() => evaluate(expression).catch(() => false), what);
  const press = async (/** @type {string} */ selector) => {
    await evaluate(`${q(selector)}.scrollIntoView({ block: 'center' })`);
    await pointerClick(tab, selector);
  };
  const editor = q('bp-agility');
  const button = '#check [data-slot=button]';
  const ready = `${editor}.readOnly === false && !${q('#check')}.hasAttribute('disabled')
    && !${q(button)}.matches(':disabled, [data-disabled], [data-pending]')`;
  // GET can see the new link before the editor has read its PUT response. The picker can already have focus
  // while that save still holds Check. Wait for the same revision on both sides before the next interaction.
  const saved = (/** @type {(section: any) => boolean} */ test, what = 'the save') =>
    until(async () => {
      const { section, rev } = await tab.draft();
      return test(section) && await evaluate(`${editor}.rev === ${JSON.stringify(rev)} && ${ready}`);
    }, `${what} on the server and in the editable page`, 15000);
  /** Selects a block on the canvas and waits for its Block content. @param {string} id */
  const select = async (id) => {
    await press(`bp-agility [data-block-id="${id}"]`);
    await tab.closeText();
    await waitFor(`${editor}.selected?.[0] === '${id}'`, `${id} selected`);
  };
  /** Runs Check once and returns the Web proof's note on the other surfaces. */
  const check = async () => {
    await until(() => evaluate(ready), 'Check');
    const rev = await evaluate(`${editor}.rev`);
    await evaluate(`${q(button)}.scrollIntoView({ block: 'center' })`);
    await evaluate(`(() => {
      const state = ${q('#proof-state')};
      window.checkStarted = false;
      new MutationObserver((_, observer) => {
        if (state.textContent !== 'Checking') return;
        window.checkStarted = true;
        observer.disconnect();
      }).observe(state, { childList: true, characterData: true, subtree: true });
    })()`);
    await pressWhenStill(tab, button);
    await until(() => evaluate('window.checkStarted'), 'the check to start');
    const start = performance.now();
    const checked = `!${q('#proof-surfaces')}.hidden
      && !/^(Not checked yet|Checking)/.test(${q('#proof-state')}.textContent)`;
    await until(() => evaluate(checked), 'the check', 60000);
    assert.equal(await evaluate(`${editor}.proofBundle?.rev`), rev, 'Check measured the saved revision');
    t.diagnostic(`Check page took ${Math.round(performance.now() - start)} ms`);
    return evaluate(`${q('#proof-surfaces')}.textContent`);
  };
  /** Shows a surface preview, at its narrow width and with dark checks to match the look. @param {string} value */
  const surface = async (value) => {
    // The page can still be moving after a scroll: press the switch once it stands still, and see that it changed.
    await pressSurface(tab, value);
    const chosen = `${q('[data-slot=agility-surface-bar] ui-segmented-control')}.value`;
    await waitFor(`${chosen} === '${value}'`, `${value} chosen`);
    if (value !== 'email') return;
    if (width === 390) await press(`${PANEL} [aria-label="Email width"] ui-segmented-control-item[value=mobile]`);
    if (scheme === 'dark') {
      await press(`${PANEL} [aria-label="Dark-mode checks"] ui-segmented-control-item[value=on]`);
      await waitFor(`${q(`${PANEL} iframe`)}.title.endsWith(', dark')`);
    }
    await waitFor(`${q(`${PANEL} [data-slot=agility-mail-preview-panel] [role=status]`)}?.textContent
      === 'Email preview ready.' && !!${mailBodyIn()}.querySelector('[data-block-id="p-see"]')`, 'the email');
  };
  /** The differences a surface lists. @param {string} region */
  const differences = (region) => evaluate(`[...document.querySelectorAll(${JSON.stringify(
    `${region} ${DIFFERENCES}`)})].map((row) => row.textContent)`);
  const fits = async () => assert.equal(await evaluate('document.documentElement.scrollWidth'), width, 'no sideways');
  return { ...tab, waitFor, press, saved, select, check, surface, differences, fits };
}

/**
 * Evaluates in a sandboxed email frame, the full-size dialog's or the inline one: its own DevTools target, picked by
 * the iframe element that owns it. @param {number} port @param {(method: string, params?: object) => Promise<any>} send
 * @param {string} slot the data-slot the frame sits in @param {string} expression
 */
export async function inDialogFrame(port, send, slot, expression) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  for (const { id, type, url, webSocketDebuggerUrl } of targets) {
    if (type !== 'iframe' || url.split('#')[0] !== 'about:srcdoc') continue;
    const { backendNodeId } = await send('DOM.getFrameOwner', { frameId: id }).catch(() => ({}));
    if (!backendNodeId) continue;
    const { object } = await send('DOM.resolveNode', { backendNodeId });
    const { result } = await send('Runtime.callFunctionOn', { objectId: object.objectId, returnByValue: true,
      functionDeclaration: `function () { return !!this.closest("[data-slot=${slot}]"); }` });
    if (!result.value) continue;
    const socket = new WebSocket(webSocketDebuggerUrl);
    try {
      await new Promise((done, reject) => Object.assign(socket, { onopen: done, onerror: reject }));
      const reply = await new Promise((done) => {
        socket.onmessage = (message) => done(JSON.parse(String(message.data)));
        socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate',
          params: { expression, returnByValue: true } }));
      });
      return reply.result.result.value;
    } finally { socket.close(); }
  }
  throw new Error(`no email frame in ${slot}`);
}
