// THROWAWAY, never merge: three ways to give the page room, chosen by ?way=1|2|3. Without it, the page is as it was.
const way = Number(new URLSearchParams(location.search).get('way')) || 0;
const NAMES = { heading: 'Heading', paragraph: 'Paragraph', figure: 'Picture', image: 'Picture', list: 'List',
  form: 'Form', action: 'Action', quote: 'Quote', callout: 'Callout' };
const WIDE = 1200; // from here way 3 is a column

const TIGHT = `
.inspector { border-top: 1px solid var(--ui-input) !important; padding-block: 10px !important; }
.inspector [data-slot=agility-block-actions] { background: var(--ui-background); }
.inspector > .panel::before { display: none !important; }
.inspector h2 { margin: 0 !important; }
.details, .details .panel { border: 0; }
.details { padding-block: 12px !important; gap: 0 32px !important; }
.details { border-top: 1px solid var(--ui-border); }
.details .panel { padding: 0 0 12px; }
.details + section { border: 0 !important; border-top: 1px solid var(--ui-border) !important; padding: 12px 0 !important; }
`;
// One row: what is chosen, its fields over the whole width, its buttons. Under 1000 px the fields have rows of their own.
const FORM = (at) => `
${at} > .panel { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: flex-start; }
${at} [data-slot=agility-panel-add] { flex: none; margin: 0 !important; min-inline-size: 7rem; flex-wrap: wrap; }
${at} [data-block-type=form] > div { grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr)); }
${at} [data-block-type=list] > div > ui-button { justify-self: start; }
${at} > .panel > [data-block-type] { flex: 1 1 20rem; min-inline-size: 0; margin: 0; }
${at} > .panel > [data-block-type]:not([hidden]) { display: flex; }
${at} > .panel > [data-block-type] > ui-field { flex: 1 1 11rem; max-inline-size: none; min-inline-size: 0; }
${at} [data-block-type] > ui-field:has([name=level]) { flex: 0 1 5rem; }
${at} [data-block-type] > ui-field:has([name=heading]) { flex: 3 1 11rem; }
${at} [data-block-type] :is(ui-input, ui-textarea, input, textarea) { inline-size: 100%; max-inline-size: none; }
${at} :is([data-block-type=list], [data-block-type=form]) > div { flex: 1; min-inline-size: 0; }
${at} [data-block-type=list] > div > div > div {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr)); }
${at} [data-slot=agility-block-errors]:empty, ${at} [data-slot=agility-block-actions]::before { display: none !important; }
${at} [data-slot=agility-block-actions] { padding: 0 !important; margin: 0 !important; flex: none; bottom: -10px !important; }
@media (width >= 1000px) { ${at} > .panel > [data-slot=agility-block-actions]:has(~ *) { padding-block-start: 22px !important; } }
@media (width < 1000px) {
  ${at} > .panel > [data-block-type], ${at} [data-slot=agility-block-actions] { flex: 1 1 100%; }
  ${at} [data-slot=agility-block-actions] { padding-block: 8px !important; }
}`;
// The line: always there, 53 px high, also with nothing chosen. "All fields" opens the form over it.
const LINE = `
main > .inspector { position: sticky !important; bottom: 0; z-index: 3; background: var(--ui-background); }
.inspector:not([data-open]) { max-height: none !important; overflow: hidden !important; padding-block: 8px !important; }
main:has(.inspector:not([data-open])) :is([data-slot=agility-block], [data-slot=agility-block] *) {
  scroll-margin: 4px 0 64px !important; }
.inspector:not([data-open]) > .panel { display: flex; flex-wrap: nowrap; gap: 8px; align-items: center;
  min-block-size: 36px; }
.inspector:not([data-open]) [data-slot=agility-panel-add] { flex: none; margin: 0 !important; flex-wrap: nowrap; }
.inspector:not([data-open]) h2 { white-space: nowrap; }
.inspector:not([data-open]) [data-slot=agility-block-empty] { margin: 0; white-space: nowrap; overflow: hidden;
  text-overflow: ellipsis; min-inline-size: 0; flex: 1 1 0; font-size: 0.875rem; }
.inspector:not([data-open]) > .panel > [data-block-type] { display: none; flex: 1 1 0; min-inline-size: 0;
  flex-wrap: nowrap; gap: 16px; align-items: center; }
.inspector:not([data-open]) [data-block-type] > ui-field { display: none; }
.inspector:not([data-open]) [data-block-type] :is([data-slot=field-description], ui-field > div:not([data-shown])) {
  display: none; }
.inspector:not([data-open]) :is([data-slot=agility-block-errors], [data-slot=agility-place-disclosure]) { display: none; }
.inspector:not([data-open]) [data-slot=agility-block-actions] { position: static; padding: 0; margin: 0;
  margin-inline-start: auto; flex: none; display: flex; flex-wrap: nowrap; gap: 8px; }
.inspector [data-slot=agility-block-actions][hidden] { display: none !important; }
.inspector:not([data-open]) [data-slot=agility-block-actions]::before,
.inspector:not([data-open]) [data-slot=agility-block-actions] > p { display: none; }
#all-fields[aria-expanded=true] { background: var(--bark-selected, var(--ui-muted)); box-shadow: inset 0 -2px 0 var(--ui-ring-border); }
.inspector > .panel:not(:has([data-slot=agility-panel-add] h2:not([hidden]))) > [data-slot=agility-panel-add] { display: none !important; }
main > .inspector { container: room / inline-size; }
@container room (width < 21rem) {
  .inspector:not([data-open]) [data-slot=agility-block-actions] > ui-button:has([data-variant=destructive]) { display: none; }
}
.inspector[data-open] { max-height: min(38dvh, 24rem); overflow: auto; }
.inspector[data-open] [data-slot=agility-block-actions] { flex: 1 1 100% !important; justify-content: flex-end; gap: 8px !important;
  padding-block: 8px !important; bottom: -10px !important; margin-block-end: -10px !important; }
@media (width >= 700px) {
  .inspector:not([data-open]) > .panel > [data-block-type]:is([data-block-type=heading], [data-block-type=paragraph],
    [data-block-type=figure], [data-block-type=action], [data-block-type=quote]):not([hidden]) { display: flex; }
  .inspector:not([data-open]) [data-block-type] > ui-field:has([name=heading], [name=level], [name=text], [name=alt],
    [name=label], [name=href]):not([hidden]) { display: flex; flex-direction: row !important; align-items: center; gap: 8px; flex: 1 1 0; width: auto;
    max-inline-size: 34rem; min-inline-size: 0; }
  .inspector:not([data-open]) [data-block-type] > ui-field:has([name=level]) { flex: 0 0 7rem !important; }
  .inspector:not([data-open]) ui-field:has([name=heading], [name=text]) > [data-slot=field-label] { display: none; }
  .inspector:not([data-open]) [data-block-type=figure] > ui-field:has([name=src]):not([hidden]) { display: flex; flex: none; }
  .inspector:not([data-open]) ui-field:has([name=src]) > :not([data-shown]) { display: none; }
  .inspector:not([data-open]) [data-shown] > :not(:last-child) { display: none; }
  .inspector:not([data-open]) [data-slot=field-label] { white-space: nowrap; }
  .inspector:not([data-open]) [data-block-type] :is(ui-input, ui-textarea) { flex: 1 1 0; min-inline-size: 0;
    inline-size: auto; }
  .inspector:not([data-open]) textarea { min-block-size: 36px; block-size: 36px !important; resize: none;
    inline-size: 100%; field-sizing: fixed !important; }
}
@media (width < 1000px) { .inspector:not([data-open]) [data-slot=agility-panel-add] ui-popover-trigger { display: none; } }
@media (width < 700px) {
  .inspector [data-slot=agility-block-actions] { gap: 6px !important; }
  .inspector [data-slot=agility-block-actions] [data-slot=button] { padding-inline: 12px; }
  .inspector:not([data-open]) :is([data-slot=agility-place-toggle], .panel [data-lab-apply]) { display: none; }
  /* Fields stands at the left edge, open or not, so the press that closes lands where the one that opened did. */
  .inspector:not([data-open]) [data-slot=agility-block-actions]:not([hidden]) { display: contents; }
  .inspector:not([data-open]) [data-slot=agility-block-actions] > :has(#all-fields) { order: -1; }
  .inspector:not([data-open]) [data-slot=agility-block-actions] > :has([data-variant=destructive]) { order: 2; }
  .inspector:not([data-open]) [data-slot=agility-panel-add] { flex: 1 1 0 !important; min-inline-size: 0 !important; }
  .inspector[data-open] [data-slot=agility-block-actions] { justify-content: flex-start !important; }
  .inspector:not([data-open]) h2 { overflow: hidden; text-overflow: ellipsis; }
}`;
const COLUMN = `
.inspector { border-top: 0 !important; }
.inspector > .panel { flex: 1 1 100% !important; }
.inspector > .panel ~ .panel { border-top: 1px solid var(--ui-border); padding-top: 12px; }
.inspector [data-slot=field] { flex: 1 1 100%; width: 100%; }
.inspector [data-block-type] :is(ui-input, ui-textarea, input, textarea) { inline-size: 100%; }
.details:empty { display: none !important; }`;

/** @param {string} css */
const add = (css) => { const style = document.createElement('style'); style.textContent = css; document.head.append(style); };

export function mountPanelRoom(editor) {
  if (!way) return;
  const aside = /** @type {HTMLElement} */ (document.querySelector('.inspector'));
  const panel = /** @type {HTMLElement} */ (aside.querySelector('[data-slot=agility-block-inspector]'));
  const title = /** @type {HTMLElement} */ (panel.querySelector('h2'));
  const empty = /** @type {HTMLElement} */ (panel.querySelector('[data-slot=agility-block-empty]'));
  const actions = /** @type {HTMLElement} */ (panel.querySelector('[data-slot=agility-block-actions]'));
  const column = way === 3 && innerWidth >= WIDE, line = way === 2 || (way === 3 && !column);
  document.documentElement.dataset.way = String(way);
  actions.firstElementChild?.setAttribute('data-lab-apply', '');
  add(TIGHT);
  if (column) {
    // The column that is there from 1660 px, from 1200 px. The rule for the scrollbar beside 1440 px goes.
    for (const style of document.querySelectorAll('style')) {
      const at = style.textContent.indexOf('/* Allow room for the scrollbar beside');
      if (at > 0) style.textContent = style.textContent.slice(0, at)
        .replaceAll('(width < 1660px)', `(width < ${WIDE}px)`).replaceAll('(width >= 1660px)', `(width >= ${WIDE}px)`)
        .replaceAll('22rem', '20rem');
    }
    aside.append(...document.querySelectorAll('.details > .panel'));
    add(COLUMN);
  } else add(FORM(line ? '.inspector[data-open]' : '.inspector'));
  if (line) {
    add(LINE);
    const host = document.createElement('ui-button'), button = document.createElement('button');
    Object.assign(button, { type: 'button', textContent: 'Fields' });
    button.dataset.slot = 'button';
    button.id = 'all-fields';
    button.setAttribute('aria-expanded', 'false');
    host.append(button);
    actions.prepend(host);
    const open = (/** @type {boolean} */ on) => {
      aside.toggleAttribute('data-open', on);
      button.setAttribute('aria-expanded', String(on));
      if (!on) return;
      requestAnimationFrame(() => {
        const block = editor.querySelector('[data-slot=agility-block][aria-selected=true]')?.getBoundingClientRect();
        const bar = parseFloat(getComputedStyle(editor).getPropertyValue('--agility-bar-height')) || 0; // what stays at the top
        const over = block ? block.bottom + 8 - aside.getBoundingClientRect().top : 0;
        if (over > 0) scrollBy({ top: Math.min(over, block.top - bar - 8), behavior: 'instant' });
      });
    };
    button.addEventListener('click', () => open(!aside.hasAttribute('data-open')));
    actions.querySelector('[data-slot=agility-place-toggle]')?.addEventListener('click', () => {
      if (!aside.hasAttribute('data-open')) open(true);
    });
    aside.querySelector('ui-field:has([name=src])')?.querySelector(':scope > div:last-of-type')?.setAttribute('data-shown', '');
    // Something wrong in a field that isn't in the line: the form opens and shows it.
    new MutationObserver(() => {
      if (aside.hasAttribute('data-open')) return;
      if ([...aside.querySelectorAll('ui-field[invalid]')].some((node) => !node.closest('[hidden]'))) open(true);
    }).observe(aside, { subtree: true, attributeFilter: ['invalid'] });
  }
  const say = () => {
    const chosen = editor.selected, block = editor.section?.blocks.find((one) => one.id === chosen[0]);
    title.textContent = chosen.length === 1 ? NAMES[block?.type] ?? 'Block' : chosen.length ? `${chosen.length} blocks` : 'Block content';
    title.hidden = !chosen.length;
    if (chosen.length > 1) empty.textContent = innerWidth < 700 ? 'Choose one to edit it.' : 'Choose one of them to edit its content.';
    else if (!chosen.length) empty.textContent = innerWidth < 700 ? 'Choose a block to edit it.' : 'Choose a block to edit it here. Double-click its words to write in the page.';
  };
  editor.addEventListener('bp-agility:select', () => { say(); requestAnimationFrame(say); });
  say();
}
