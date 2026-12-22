// Publish, beside the editor: first what readers would get, then the press that makes it public. It asks Barkpark only
// when the author presses, and publishes only on Publish now. While something has to be done first, it says so in one
// sentence and has no button.
import { SAY } from './barkpark-publish-answer.js';
import { createChromeButton } from './button.js';

/** @typedef {import('./barkpark-publish.js').Review} Review */
/** @typedef {import('../core/publish-changes.js').Change} Change */
/** The mounted editor. @typedef {{ editor: HTMLElement & { focusBlock(id: string): boolean }, publishBlock: string,
 *   reviewPublish(): Promise<Review>, publish(review: Review): Promise<unknown> }} App */

const READY = 'This page has changes that readers don’t see yet.';
const NOT_YET = 'Nothing is published yet.';
const FIRST = `Readers can’t see this page now. This is what they will get. ${NOT_YET}`;
const SAME = 'Readers will see no difference. Only the way Barkpark stores the page changes.';
const REPLACED = 'Someone else published this page after you opened it. If you publish, yours replaces theirs.';
const AGAIN = 'Nothing was published. The page changed, or you waited more than 30 minutes. '
  + 'These are the changes as they are now.';
const DONE = 'Published. Readers see this page now.';
const LAST = 'When you publish, this takes the place of what readers see now. Agility can’t undo a publish. '
  + 'To change the page again, edit it and publish once more.';
const FIRST_LAST = 'When you publish, everyone who can open the site can read this page. Agility can’t undo a publish.';
const KINDS = { added: 'New', removed: 'Removed', changed: 'Changed', moved: 'Moved', stored: '' };
const FLAT = 'margin:0;max-width:70ch;overflow-wrap:anywhere;';
let next = 0;

/** @param {Document} doc @param {string} tag @param {string} [text] @param {string} [style] */
function make(doc, tag, text = '', style = '') {
  const node = doc.createElement(tag);
  if (text) node.textContent = text;
  if (style) node.setAttribute('style', style);
  return node;
}

/** One change: what it is, then its words now and after, whole. Side by side where there is room.
 * @param {Document} doc @param {Change} change */
function row(doc, { kind, what, from, to }) {
  const item = make(doc, 'li', '', 'display:grid;gap:.5rem;padding-block:1rem;min-width:0;overflow-wrap:anywhere;'
    + 'border-block-start:1px solid var(--ui-input)');
  const name = make(doc, 'p', '', 'margin:0');
  name.append(make(doc, 'strong', KINDS[kind]), ` · ${what}`);
  item.append(name);
  if (kind === 'moved') return item;
  if (kind === 'changed' && from === to) {
    item.append(make(doc, 'p', 'The words are the same. Something else is different, such as its place or formatting.',
      'margin:0'));
    return item;
  }
  const sides = make(doc, 'dl', '', 'margin:0;display:grid;gap:.5rem;'
    + 'grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr))');
  // The new words have the strong line, so the eye finds what will be public.
  for (const [label, words, line, had] of /** @type {const} */ ([
    ['Readers see now', from, '1px solid var(--ui-input)', kind !== 'added'],
    ['After you publish', to, '3px solid var(--ui-foreground)', kind !== 'removed'],
  ])) {
    if (!had) continue;
    const side = make(doc, 'div', '', `min-width:0;padding:.125rem .75rem;border-inline-start:${line}`);
    side.append(make(doc, 'dt', label, 'font-size:.8125rem;font-weight:600;margin-block-end:.25rem'),
      make(doc, 'dd', words || 'Nothing', 'margin:0;white-space:pre-wrap;max-block-size:16rem;overflow:auto'));
    sides.append(side);
  }
  item.append(sides);
  return item;
}

/** @param {App} app what `mountAgilityEditor` returned @param {Element} container
 * @param {{ onPublished?: () => void, checkFirst?: string }} [options] `checkFirst` is said while this version hasn't
 *   passed a check, for a host where the author can't just press Check page */
export function mountPublishPanel(app, container, { onPublished, checkFirst = SAY.checkFirst } = {}) {
  const doc = container.ownerDocument;
  const root = make(doc, 'section', '', 'box-sizing:border-box;max-width:64rem;padding:1rem;display:grid;gap:1rem;'
    + 'grid-template-columns:minmax(0,1fr);border:1px solid var(--ui-input);border-radius:var(--ui-radius);'
    + 'background:var(--ui-background);color:var(--ui-foreground)');
  root.dataset.slot = 'agility-publish-panel';
  const title = make(doc, 'h2', 'Publish', 'margin:0');
  title.id = `agility-publish-title-${next += 1}`;
  root.setAttribute('aria-labelledby', title.id);
  const status = make(doc, 'p', '', `${FLAT}white-space:pre-line;scroll-margin-block:1rem;`
    + 'padding:.25rem .5rem;margin-inline:-.5rem');
  status.setAttribute('role', 'status');
  status.tabIndex = -1;
  const list = make(doc, 'ul', '', 'margin:0;padding:0;list-style:none;display:grid;'
    + 'grid-template-columns:minmax(0,1fr)');
  // Without its marks a list is no list to some screen readers.
  list.setAttribute('role', 'list');
  list.setAttribute('aria-label', 'What changes for readers');
  const rest = make(doc, 'p', '', FLAT), last = make(doc, 'p', '', FLAT);
  last.id = `${title.id}-last`;
  const row_ = 'display:flex;flex-wrap:wrap;gap:.5rem';
  const actions = make(doc, 'div', '', row_), fixes = make(doc, 'div', '', row_);
  const look = createChromeButton(doc, 'See what changes', () => { void show(); }, true);
  const send = createChromeButton(doc, 'Publish now', () => { void publish(); }, true);
  const cancel = createChromeButton(doc, 'Don’t publish', () => { idle(); status.focus(); }, true);
  const buttons = [look, send, cancel];
  send.slot.dataset.variant = 'solid';
  send.slot.setAttribute('aria-describedby', last.id);
  actions.append(...buttons.map(({ host }) => host));
  root.append(title, status, fixes, list, rest, last, actions);
  container.append(root);

  /** @type {Review | undefined} */ let review;
  /** What the last press came to, until the page changes. */ let said = '';
  let busy = false, gone = false, block = '';

  /** Moves to what happened, unless the author has gone on to something else meanwhile. */
  function land() {
    const at = doc.activeElement;
    if (!at || at === doc.body || root.contains(at)) status.focus();
  }
  /** @param {string} text */
  function say(text) { if (status.textContent !== text) status.textContent = text; }
  /** Only the buttons that can do something are there. @param {(typeof look)[]} [shown] */
  function offer(shown = []) {
    const held = actions.contains(doc.activeElement);
    for (const button of buttons) {
      button.host.hidden = !shown.includes(button);
      button.setDisabled(busy || button.host.hidden);
    }
    actions.hidden = !shown.length;
    last.hidden = !review || !shown.includes(send);
    last.textContent = last.hidden ? '' : review.first ? FIRST_LAST : LAST;
    // Focus never falls out of the panel with the button it was on.
    if (held && !shown.some(({ host }) => host.contains(doc.activeElement))) status.focus();
  }
  /** @param {readonly Change[]} [changes] */
  function draw(changes = []) {
    const seen = changes.filter(({ kind }) => kind !== 'stored'), kept = changes.length - seen.length;
    list.replaceChildren(...seen.map((change) => row(doc, change)));
    list.hidden = !seen.length;
    rest.hidden = !kept;
    rest.textContent = kept ? `${seen.length ? 'Also, ' : ''}${kept} ${kept === 1 ? 'part is' : 'parts are'} stored `
      + 'in a newer form. It looks the same to readers.' : '';
  }
  /** @param {{ id: string, name: string }[]} [blocks] */
  function fix(blocks = []) {
    fixes.replaceChildren(...blocks.map(({ id, name }) => {
      const button = createChromeButton(doc, `Go to ${name}`, () => { app.editor.focusBlock(id); }, true);
      button.setDisabled(false);
      return button.host;
    }));
    fixes.hidden = !blocks.length;
  }
  /** Nothing is being looked at. */
  function idle() {
    review = undefined;
    draw();
    block = app.publishBlock;
    say(said || (block === SAY.checkFirst ? checkFirst : block) || READY);
    offer(block || said ? [] : [look]);
  }
  /** The page or its check changed. What was looked at no longer holds. */
  function changed() {
    if (busy || gone) return;
    said = '';
    fix();
    idle();
  }

  /** Check page answers without an event of its own. */
  function checked() { if (app.publishBlock !== block) changed(); }

  /** @param {string} [why] what stopped the publish before this */
  async function show(why = '') {
    said = '';
    fix();
    draw();
    busy = true;
    send.slot.textContent = 'Publish now';
    send.host.setAttribute('aria-label', 'Publish now');
    say(`${why ? `${why}\n\n` : ''}Asking Barkpark what would change…`);
    status.focus();
    offer([look]);
    /** @type {any} */ let error;
    try { review = await app.reviewPublish(); } catch (reason) { error = reason; }
    busy = false;
    if (gone) return;
    if (error) return failed(error);
    draw(review.changes);
    const count = list.children.length;
    const next = `Readers will see ${count} ${count === 1 ? 'change' : 'changes'}. ${NOT_YET}`;
    say([why, !count ? SAME : review.first ? FIRST : next, review.replaced ? REPLACED : ''].filter(Boolean)
      .join('\n\n'));
    offer([send, cancel]);
    land();
  }
  async function publish() {
    if (!review || busy) return;
    busy = true;
    say('Publishing…');
    offer([send, cancel]);
    status.focus();
    /** @type {any} */ let error;
    try { await app.publish(review); } catch (reason) { error = reason; }
    busy = false;
    if (gone) return;
    if (error?.reason === 'outdated') return void show(AGAIN);
    if (error?.reason === 'unconfirmed') {
      say(error.message);
      send.slot.textContent = 'Publish again';
      send.host.setAttribute('aria-label', 'Publish again');
      return offer([send]);
    }
    if (error) return failed(error);
    said = DONE;
    idle();
    land();
    onPublished?.();
  }
  /** @param {any} error */
  function failed(error) {
    review = undefined;
    draw();
    said = error.reason === 'unchecked' ? checkFirst : error.message;
    say(said);
    fix(error.toFix?.blocks);
    // Trying again helps only when Barkpark was busy or away.
    offer(error.reason === 'failed' ? [look] : []);
    land();
  }

  const bar = app.editor.querySelector('[data-slot=agility-publish] [data-slot=button]');
  const Observer = doc.defaultView?.MutationObserver;
  // The bar's Publish request follows Check page. What stands here follows it.
  const watch = bar && Observer ? new Observer(checked) : undefined;
  watch?.observe(bar, { attributes: true, attributeFilter: ['data-disabled', 'title'] });
  app.editor.addEventListener('bp-agility:ops', changed);
  app.editor.addEventListener('bp-agility:unsaved', changed);
  // The bar's Publish request goes on to here.
  const requested = () => { if (!busy && !review) void show(); };
  app.editor.addEventListener('bp-agility:publish-request', requested);
  draw();
  fix();
  idle();
  return { refresh: changed, destroy() {
    gone = true;
    watch?.disconnect();
    app.editor.removeEventListener('bp-agility:ops', changed);
    app.editor.removeEventListener('bp-agility:unsaved', changed);
    app.editor.removeEventListener('bp-agility:publish-request', requested);
    root.remove();
  } };
}
