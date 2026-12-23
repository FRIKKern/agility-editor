// The second review's points: how a wrong page came through, and how a right one was stopped. For each, as in
// text-owner-nine.mjs: what is changed, the case that must see it, and what it then says, or no words when the case
// must pass.
import { line, SHELL, STATE, twice } from './text-owner-breaks.mjs';
import { casesOf, titleOf } from './text-owner-cases.mjs';
import { BAR_SILENT, PANEL_SILENT, UNDRAWN } from './text-owner-nine.mjs';
import { NOTHING } from './text-owner-order.mjs';

/** Every case that needs a save, a load or a picture to wait. */
const WAITS = new RegExp(['^writing on, (?!an answer at once|no answer)', 'during a save',
  'that is itself being saved',
  'when the answer comes', 'while it is saved', 'when the save fails', 'in the middle of', 'written during saves',
  'after a save that failed', 'a save is answered', 'the next save starts', 'version is told of', 'another title',
  'then words in the same paragraph', 'waiting in a panel field', '\\+ Block', 'is on its way',
  'is being read'].join('|'));
const WAITING = casesOf({}).map(titleOf).filter((name) => WAITS.test(name));
const FAILS = ['saves that fail with 500', 'saves that are refused with 422', 'a connection that breaks']
  .map((how) => `writing on, ${how}`);
const page = (/** @type {string[]} */ names) => names.map((name) => `${name}, page`);
const app = (/** @type {string[]} */ names) => names.map((name) => `${name}, app`);
const LOCK = 'a lock while words are in ', PICTURE = ['another block is chosen while a picture is being read'];
const AGENT = ['an agent changes another paragraph while a text is open that nobody writes in'];
const FAILS_TOO = ['the page can’t be drawn after a step, and the save fails'];
const ERROR = '`Draft not saved. Your edits are still here. ${error.message}`';
/** Told in these words, and not in the editor's own. */
const lock = (/** @type {string} */ words) => ({ files: [BAR_SILENT, PANEL_SILENT,
  [SHELL, 'const ledger = createFieldLedger();', `const ledger = createFieldLedger();
    new MutationObserver(() => { if (el.hasAttribute('readonly')) byId('draft-error').textContent = '${words}'; })
      .observe(el, { attributes: true, attributeFilter: ['readonly'] });`],
  ['standalone-leave.js', 'if (doc.activeElement !== field) done();',
    'if (doc.activeElement !== field && !field?.readOnly) done();'],
] });
/** The step is kept and sent although it can't be drawn, and the editor says so itself, whoever holds it. */
const TOLD = { files: [UNDRAWN, ['controller.js',
  'if (!syncView(at, refocus || follow, follow && target?.focus)) return;',
  `let drawn = true;
      try { drawn = syncView(at, refocus || follow, follow && target?.focus); }
      catch { document.body.append(Object.assign(document.createElement('p'), { role: 'alert',
        textContent: 'Your words are kept, but this page could not be shown.' })); }
      if (!drawn) return;`]] };

/** @type {import('./text-owner-nine.mjs').Nine[]} */
export const SIX = [
  ['1', 'nothing waits: every answer comes at once', WAITING, { eager: true }, new RegExp(NOTHING)],
  ['2', 'the leave warning goes when the author leaves the locked field', page([`${LOCK}a panel field`]),
    { files: [PANEL_SILENT] },
    /leaving does not ask once the box is left/],
  ['3', 'the picture is dropped when another block is chosen', page(PICTURE),
    line('picture-jobs.js', "if (!now) return 'gone';", "if (!now || place.block()?.id !== start.id) return 'gone';"),
    /dropped without a word/],
  ['3', 'the agent’s step comes while the text is open', page(AGENT),
    line('standalone-history.js', 'if (!text) return step();', 'if (text || !text) return step();'),
    /page meanwhile/],
  ['3', 'the page goes on saying “Saving…” after a save that failed', page(FAILS),
    line(STATE, 'offer(error.toFix?.blocks);\n        show(saveError);', 'offer(error.toFix?.blocks);'),
    /goes on saying/],
  ['3', 'the app goes on saying “Saving…” after a save that failed', app(FAILS),
    line('app.js', "if (saving) show('error');", "if (saving) return report('pending', 'Saving…');"),
    /goes on saying/],
  ['3', 'the page does not say that it is not saved', page(FAILS),
    line(STATE, ERROR, '`Your edits are still here. ${error.message.replace(/^Couldn.*/, "")}`'),
    /that it is not saved/],
  ['3', 'the page does not say why', page(FAILS.slice(0, 2)),
    line(STATE, ERROR, "'Draft not saved. Your edits are still here.'"), /not say why/],
  ['3', 'the page does not say that the words are here', page(FAILS.slice(1, 2)),
    line(STATE, ERROR, '`Draft not saved. ${error.message}`'), /words are here/],
  ['4', 'right: the lock is told in other words', page([`${LOCK}a text`, `${LOCK}a panel field`]),
    lock('This page is view-only. Your changes are safe.')],
  ['4', 'right: the lock is told in other words', page([`${LOCK}a text`, `${LOCK}a panel field`]),
    lock('You can’t edit this page right now. What you wrote is still here.')],
  ['4', 'only the lock is told, not the words', page([`${LOCK}a text`]), lock('Read-only: edit locked'),
    /not told of the words/],
  ['4', 'right: the editor says itself that the page can’t be drawn', twice('the page can’t be drawn after a step'),
    TOLD],
  ['4', 'the advice is to reload, and the step isn’t saved', app(FAILS_TOO),
    line('key-note.js', 'and Undo takes it back.', 'so reload the page.'), /told to reload/],
  ['4', 'that it isn’t saved stands behind another line', page(FAILS_TOO),
    line('said-place.js', "['error', 'fault', 'answer', ", "['answer', 'error', 'fault', "), /not told first/],
  ['4', 'right: “Saving...” with three full stops', page(['writing on, answers three paragraphs late']),
    line(STATE, "save: 'Saving…'", "save: 'Saving...'")],
  ['“Saved”', '“Saved” without a full stop is said between two saves',
    page(['writing on, answers three paragraphs late']),
    { files: [[SHELL, 'if (!more) saveState.succeeded(', 'saveState.succeeded('],
      [STATE, "else if (saving) show(saveError ? all : '', Boolean(saveError));", "else if (saving) show('Saved');"],
      [SHELL, 'if (saving) return save(', `if (saving) await new Promise((done) => setTimeout(done, 200));
    if (saving) return save(`]] }, /too early/],
];
