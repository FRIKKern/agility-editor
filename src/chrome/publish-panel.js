// Publish, beside the editor: first a step that says what a publish does to what readers have, then the press that
// makes the page public. It asks Barkpark only when the author presses, and publishes only on Publish now. It says only
// what is known. While something has to be done first, it says so in one sentence and has no button.
import { SAY } from './barkpark-publish-answer.js';
import { createChromeButton } from './button.js';

/** @typedef {import('./barkpark-publish.js').Review} Review */
/** The mounted editor. @typedef {{ editor: HTMLElement & { focusBlock(id: string): boolean }, publishBlock: string,
 *   unsaved: boolean, publishLanded: boolean, publishUnconfirmed: boolean, reviewPublish(): Promise<Review>,
 *   publish(review: Review): Promise<unknown> }} App */

const READY = 'This page is saved as a draft.';
const FIRST = 'Readers can’t see this page now.';
const AGAIN = 'Readers can see a version of this page now.';
const NOT_YET = 'Your version isn’t published yet.';
const WAITING = 'Barkpark hasn’t had your last publish. It may still arrive.';
const WHOLE = 'It publishes the whole draft, also what isn’t shown here, such as the page’s title.';
const SEE = 'To see how your version looks for readers, use Check page.';
const REPLACED = 'Someone else published this page after you opened it. If you publish, yours replaces theirs.';
const DONE = 'Published. Readers see this page now.';
const OLDER = 'The version you published is public. What you have written since isn’t. '
  + 'Save it, then publish again to publish that too.';
const UNSURE = 'It isn’t clear whether this page was published.';
const FIND = 'Press Ask Barkpark to find out. That publishes nothing.';
const GONE = 'That block is no longer on the page.';
const LAST = 'When you publish, this takes the place of what readers see now. Agility can’t undo a publish. '
  + 'To change the page again, edit it and publish once more.';
const FIRST_LAST = 'When you publish, everyone who can open the site can read this page. Agility can’t undo a publish.';
const START = 'Publish…', SEND = 'Publish now', STOP = 'Don’t publish';
const FLAT = 'margin:0;max-width:70ch;overflow-wrap:anywhere;';
let next = 0;
/** How many panels stand in for the bar's Publish request. @type {WeakMap<Element, number>} */
const panels = new WeakMap();

/** @param {Document} doc @param {string} tag @param {string} [text] @param {string} [style] */
function make(doc, tag, text = '', style = '') {
  const node = doc.createElement(tag);
  if (text) node.textContent = text;
  if (style) node.setAttribute('style', style);
  return node;
}

/** @param {App} app what `mountAgilityEditor` returned @param {Element} container
 * @param {{ onPublished?: () => void, checkFirst?: string }} [options] `checkFirst` is said while this version hasn't
 *   passed a check, for a host where the author can't just press Check page. Nothing here then points to it. */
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
  const last = make(doc, 'p', '', FLAT);
  last.id = `${title.id}-last`;
  const row_ = 'display:flex;flex-wrap:wrap;gap:.5rem';
  const actions = make(doc, 'div', '', row_), fixes = make(doc, 'div', '', row_);
  const look = createChromeButton(doc, START, () => { void show(); }, true);
  const send = createChromeButton(doc, SEND, () => { void publish(); }, true);
  const cancel = createChromeButton(doc, STOP, () => { leave(); }, true);
  const buttons = [look, send, cancel];
  send.slot.dataset.variant = 'solid';
  send.slot.setAttribute('aria-describedby', last.id);
  actions.append(...buttons.map(({ host }) => host));
  root.append(title, status, fixes, last, actions);
  container.append(root);

  /** @type {Review | undefined} */ let review;
  /** What the last press came to, until the page changes. */ let said = '';
  /** `owed`: the author has published, and hasn't been told that it worked. `mine`: the author's own published
   * version was the one shown, when this last looked. */
  let busy = false, gone = false, block = '', owed = false, mine = false;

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
    name(look, app.publishUnconfirmed ? 'Ask Barkpark' : START);
    for (const button of buttons) {
      button.host.hidden = !shown.includes(button);
      button.setDisabled(busy || button.host.hidden);
    }
    actions.hidden = !shown.length;
    last.hidden = !review || !shown.includes(send);
    last.textContent = last.hidden ? '' : `${review.first ? FIRST_LAST : LAST} ${WHOLE}`;
    // Focus never falls out of the panel with the button it was on.
    if (held && !shown.some(({ host }) => host.contains(doc.activeElement))) status.focus();
  }
  /** @param {{ id: string, name: string }[]} [blocks] */
  function fix(blocks = []) {
    fixes.replaceChildren(...blocks.map(({ id, name }) => {
      const button = createChromeButton(doc, `Go to ${name}`, () => {
        if (app.editor.focusBlock(id)) return;
        // What there is to fix stays in view.
        const gone = make(doc, 'span', GONE);
        gone.tabIndex = -1;
        button.host.replaceWith(gone);
        gone.focus();
      }, true);
      button.setDisabled(false);
      return button.host;
    }));
    fixes.hidden = !blocks.length;
  }
  /** Nothing is being looked at. A publish that worked is told here only, once, whoever found out. The app knows it
   * from `standing` in barkpark-publish.js. */
  function idle() {
    const landed = owed && app.publishLanded, unsure = app.publishUnconfirmed;
    if (landed) said = app.unsaved ? OLDER : DONE;
    mine = app.publishLanded;
    review = undefined;
    owed = unsure;
    block = app.publishBlock;
    const first = block === SAY.checkFirst ? checkFirst : block;
    say(said || (unsure ? `${UNSURE} ${first || FIND}` : first || READY));
    offer(block || said ? [] : [look]);
    if (landed) onPublished?.();
  }
  /** The page or its check changed. What was looked at no longer holds. */
  function changed() {
    if (busy || gone) return;
    said = '';
    fix();
    idle();
  }

  /** @param {{ host: HTMLElement, slot: HTMLElement }} button @param {string} label */
  function name({ host, slot }, label) {
    slot.textContent = label;
    host.setAttribute('aria-label', label);
  }
  function leave() {
    idle();
    status.focus();
  }
  /** Check page answers without an event of its own, and a reopen or a save may have found something out. */
  function checked() {
    // Somebody else's page may have been opened in its place. Then nothing here is about the author's publish.
    if (app.publishBlock !== block || app.publishLanded !== mine) changed();
  }

  /** @param {string} [why] what stopped the publish before this */
  async function show(why = '') {
    said = '';
    fix();
    busy = true;
    name(send, SEND);
    name(cancel, STOP);
    say(`${why ? `${why}\n\n` : ''}Asking Barkpark…`);
    // Only a press moves focus. The author may have gone back to writing meanwhile.
    if (why) land(); else status.focus();
    offer([look]);
    /** @type {any} */ let error;
    try { review = await app.reviewPublish(); } catch (reason) { error = reason; }
    busy = false;
    if (gone) return;
    if (error) return failed(error);
    const { first, replaced } = review;
    const known = `${first ? FIRST : AGAIN} ${app.publishUnconfirmed ? WAITING : NOT_YET}`;
    say([why, known, checkFirst === SAY.checkFirst && SEE, replaced && REPLACED].filter(Boolean).join('\n\n'));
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
    if (error?.reason === 'outdated') {
      if (!app.unsaved) return void show(error.message);
      said = `${error.message} Save what you have written since first.`;
      idle();
      return land();
    }
    if (error?.reason === 'unconfirmed') {
      owed = true;
      say(error.message);
      name(send, 'Publish again');
      name(cancel, 'Not now');
      return offer([send, cancel]);
    }
    if (error) return failed(error);
    owed = true;
    idle();
    land();
  }
  /** @param {any} error */
  function failed(error) {
    if (owed && app.publishLanded) {
      idle();
      return land();
    }
    review = undefined;
    // What has to be done first may have changed while Barkpark was asked.
    block = app.publishBlock;
    said = error.message.replace(SAY.checkFirst, checkFirst);
    say(said);
    fix(error.toFix?.blocks);
    // Trying again helps only when Barkpark was busy or away.
    offer(['failed', 'unconfirmed'].includes(error.reason) ? [look] : []);
    land();
  }

  const asks = /** @type {HTMLElement | null} */ (app.editor.querySelector('[data-slot=agility-publish]'));
  const bar = asks?.querySelector('[data-slot=button]'), held = Boolean(asks?.contains(doc.activeElement));
  /** One place says whether the page can be published: the bar's Publish request is away while a panel is here.
   * @param {number} more */
  function standIn(more) {
    if (!asks) return;
    const count = (panels.get(asks) ?? 0) + more;
    panels.set(asks, count);
    asks.hidden = count > 0;
    // Its own style would show it.
    asks.style.display = count > 0 ? 'none' : 'grid';
  }
  const Observer = doc.defaultView?.MutationObserver;
  // It still follows Check page, unseen. What stands here follows it.
  const watch = bar && Observer ? new Observer(checked) : undefined;
  watch?.observe(bar, { attributes: true, attributeFilter: ['data-disabled', 'title'] });
  app.editor.addEventListener('bp-agility:ops', changed);
  app.editor.addEventListener('bp-agility:unsaved', changed);
  app.editor.addEventListener('bp-agility:reopen', checked);
  fix();
  idle();
  standIn(1);
  if (held) status.focus();
  return { refresh: changed, destroy() {
    if (gone) return;
    gone = true;
    standIn(-1);
    watch?.disconnect();
    app.editor.removeEventListener('bp-agility:ops', changed);
    app.editor.removeEventListener('bp-agility:unsaved', changed);
    app.editor.removeEventListener('bp-agility:reopen', checked);
    root.remove();
  } };
}
