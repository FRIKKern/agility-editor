// What a developer is told when the editor is put in an app the wrong way (docs/SDK.md). Every word in it is written
// here: a value, an id or anything else from the page never comes out, whatever a check finds.
import { fieldIssue } from '../model/doc-fields.js';
import { readHeadings } from '../model/heading-sizes.js';
export { setHeadings } from '../canvas/lead.js';
import { createNewPage } from '../model/new-page.js';
import { migrateSection } from '../model/migrate-section.js';
import { fieldCopyError } from '../model/saved-fields.js';

const TOKEN = 'the name of a token, such as token:row.m or token:gap.m', FRAME = 'an object with cols and places';
/** What each part of a section should be. */
const SHAPE = { section: 'an object with type, id, blocks and layout', type: '"section"', variant: '"wide" or "inset"',
  blocks: 'a list of objects, each with an id and a type', layout: 'an object with mode, grid, frames and relations',
  mode: '"place"', grid: 'an object with row and gap', row: TOKEN, gap: TOKEN, wide: FRAME, compact: FRAME,
  frames: 'an object with wide and compact, exactly one of them with ref: true', ref: 'true or false',
  cols: 'a whole number from 1', pin: 'an object with by and reason', z: 'a whole number', focal: 'two numbers, 0 to 1',
  places: 'an object with a place for each block, by the id of a block in this section',
  area: 'four grid lines, [top, left, bottom, right], counted from 1 and inside cols',
  relations: 'a list of lead and align, about blocks in this section' };
/** @type {WeakSet<Document>} */ const told = new WeakSet(), toldParts = new WeakSet();
const OPTIONS = ['section', 'fields', 'values', 'barkpark', 'signal', 'headings'];
/** @type {WeakSet<object>} */ const taken = new WeakSet();

/** What an editor held as its page was opened again. An editor takes it back as it is, whatever is wrong with it: it is
 * the only place those words are. @template {object} T @param {T} page @returns {T} */
export function takenOut(page) {
  taken.add(page);
  return page;
}

const isRecord = (/** @type {unknown} */ value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const SIGNAL = '`signal` should be an AbortSignal, such as `new AbortController().signal`.';
const notSignal = (/** @type {any} */ signal) => signal != null && typeof signal.throwIfAborted !== 'function';
/** The refusal of what isn't a signal, such as the event a button gives `app.save`. @param {unknown} signal
 * @returns {Promise<never> | undefined} */
export const wrongSignal = signal => notSignal(signal) ? Promise.reject(new TypeError(SIGNAL)) : undefined;

/** What an app gives, before anything is loaded or put in. Gives back its sizes for headings, read.
 * @param {any} container @param {any} options */
export function checkGiven(container, options) {
  // An element, or a shadow root.
  if (container?.nodeType !== 1 && container?.nodeType !== 11) throw new TypeError(`The container isn’t ${
    container == null ? 'there' : 'an element'}. Give \`mountAgilityEditor\` an element that is on the page.`);
  if (!isRecord(options)) throw new TypeError('The options should be an object.');
  if (taken.has(options)) return;
  const { barkpark, section, fields, values, signal, headings } = options;
  if (notSignal(signal)) throw new TypeError(SIGNAL);
  const { sizes, wrong } = readHeadings(headings);
  if (wrong) throw new TypeError(`\`${wrong.path}\` ${wrong.message}.`);
  // Else the app gets the empty page, and takes it for its own.
  if (!barkpark && section == null) {
    for (const name of ['barkpark', 'section']) if (Object.hasOwn(options, name)) throw new Error(
      `\`${name}\` is empty, so there is no page to open. Leave it out to get an empty page.`);
    if (Object.keys(options).some((key) => !OPTIONS.includes(key))) throw new Error(
      `One of the options isn’t known, and there is no page to open. The options are \`${OPTIONS.join('`, `')}\`.`);
  }
  if (fields != null && !(Array.isArray(fields) && fields.every((field, i) => !fieldIssue(fields.slice(0, i), field))))
    throw new Error('Invalid fields. `fields` should be a list of objects, each with a name of its own, a title and a '
      + 'type: string, text, portableDoc, image, url, boolean or number.');
  if (values != null && !isRecord(values))
    throw new Error('Invalid values. `values` should be an object with a value for each field, by the field’s name.');
  const ids = Array.isArray(section?.blocks) ? section.blocks.map((/** @type {any} */ block) => block?.id) : [];
  if (ids.some((id, i) => id != null && ids.indexOf(id) !== i)) throw new Error('Invalid editor section. blocks: two '
    + 'blocks have the same id, and each needs one of its own. docs/SDK.md shows a whole section.');
  if (barkpark && (section || fields || values)) throw new Error('Choose a local section or a Barkpark draft.');
  return sizes;
}

/** The page an app gives by itself, or an empty one. @param {{ section?: any, fields?: any, values?: any }} given */
export const localPage = ({ section, fields, values }) => structuredClone({ section: section ?? createNewPage(),
  fields, values: values ?? {}, rev: '0' });

/** @param {Element} container */
export const holdsEditor = container =>
  [...container.children].some(child => child.getAttribute('data-slot') === 'agility-workspace');

/** Lets clean-up that is already in line run. An app may mount, give that up and mount again, as React does in
 * development, and destroy the first editor once its mount is over. With `.then` or `await` that is one promise step
 * later, but each function of the app's own around the mount adds one, so no number of steps is enough for all. A new
 * task comes after every one of them. A message starts it, as a timer could be held back. Some test pages have no
 * messages, and get the timer. @returns {Promise<void>} */
export const nextTask = () => new Promise(done => {
  if (typeof MessageChannel !== 'function') return void setTimeout(done, 0);
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); port2.close(); done(); };
  port2.postMessage('');
});

/** A container holds one live editor. Asked right before the next one would go in. @param {Element} container */
export function refuseSecond(container) {
  if (holdsEditor(container))
    throw new Error('This container already holds an editor. Call `app.destroy()` on that one first.');
}

/** Refuses fields the editor can't copy, before anything of the open page is replaced.
 * @param {{ fields?: unknown }} draft */
export function checkCopy({ fields }) {
  const why = fieldCopyError(fields);
  if (why) throw new Error(why);
}

/** Where a section can't be read, up to three places, and what should be there. @param {unknown} section */
export function invalidSection(section) {
  /** @type {Set<string>} */ const found = new Set();
  try { migrateSection(section); } catch (error) {
    for (const { code, path } of error.findings) {
      /** @type {string[]} */ const all = path.split('.');
      const keys = all.map((key, i) => Object.hasOwn(SHAPE, key)
        || (/^\d{1,4}$/.test(key) && /^(blocks|relations)$/.test(all[i - 1])) ? key : '…');
      const part = keys.findLast(key => Object.hasOwn(SHAPE, key)) ?? 'section';
      const should = /^(stored-data|unsafe-key)$/.test(code) ? 'everything in a section should be plain JSON'
        : `${part} should be ${SHAPE[part]}`;
      found.add(`${path ? keys.join('.') : 'section'}: ${should}`);
    }
  }
  return new Error(`Invalid editor section. ${[...found].slice(0, 3).join('; ')}. docs/SDK.md shows a whole section.`);
}

/** One line in the console for a page without the styles. It looks when the page and its stylesheets have loaded, and
 * says nothing where it can't tell: no window, nothing drawn, or a stylesheet that never came.
 * @param {Element} editor */
export function tellWithoutStyles(editor) {
  const doc = editor.ownerDocument, win = doc.defaultView;
  if (!win || told.has(doc)) return;
  const again = (/** @type {EventTarget} */ on) =>
    on.addEventListener('load', () => tellWithoutStyles(editor), { once: true });
  if (doc.readyState !== 'complete') return again(win);
  const late = [...doc.querySelectorAll('link')].find(link => link.relList.contains('stylesheet') && !link.sheet);
  if (late) return again(late);
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  if (!canvas?.getClientRects().length || canvas.getRootNode() !== doc) return;
  const style = win.getComputedStyle(canvas);
  const lacks = [style.display !== 'grid' && 'the layout styles (`@agility/editor/css`)',
    !style.getPropertyValue('--ui-background') && 'BarkUI’s styles'].filter(Boolean).join(' and ');
  if (!lacks) return;
  told.add(doc);
  win.console.warn(`Agility: this page lacks ${lacks}, so the editor looks wrong. `
    + 'Load them as docs/SDK.md says under “Mount a workspace”.');
}

/** How long an app has to load its parts after the page, as View waits for its own (../chrome/view-menu.js). */
const LATE = 2000;
/** The parts docs/SDK.md asks for, by their elements. A form or a menu is drawn first when the author opens it, so what
 * is drawn just now doesn't tell. test/sdk-parts.test.mjs holds them to what `@agility/editor/parts` registers. */
export const USED = ['ui-button', 'ui-checkbox', 'ui-dialog', 'ui-field', 'ui-input', 'ui-popover',
  'ui-segmented-control', 'ui-select', 'ui-textarea', 'ui-toolbar'];
/** One line in the console with the parts that aren't there. It says when it looked, so it is true also of an app that
 * loads them later still. @param {Element} editor */
export function tellWithoutParts(editor) {
  const doc = editor.ownerDocument, win = doc.defaultView;
  if (!win?.customElements || toldParts.has(doc)) return;
  const look = () => win.setTimeout(() => {
    if (toldParts.has(doc) || !editor.isConnected) return;
    const lacking = USED.filter((name) => !win.customElements.get(name));
    if (!lacking.length) return;
    toldParts.add(doc);
    win.console.warn(`Agility: 2 seconds after the page, these BarkUI parts weren’t loaded: ${lacking.join(', ')}. `
      + 'What needs them doesn’t work until they are. docs/SDK.md says how to load them, under “Mount a workspace”.');
  }, LATE);
  if (doc.readyState === 'complete') look();
  else win.addEventListener('load', look, { once: true });
}
