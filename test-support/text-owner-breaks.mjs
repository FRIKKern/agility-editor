// One changed line for each text-owner case that passes, and what the case then says (scripts/text-owner-proof.mjs).
const SHELL = 'standalone-shell.js', STATE = 'standalone-save-state.js', STORE = 'standalone-history-store.js';
const ANSWER = 'el.rev = draft.rev;';
/** @param {string} file @param {string} find @param {string} put */
const line = (file, find, put) => ({ files: /** @type {[string, string, string][]} */ ([[file, find, put]]) });
const BLIND = { blind: true };
const BLUR = line(SHELL, ANSWER, `${ANSWER} document.activeElement?.blur();`);
const CARET = line(SHELL, ANSWER, `${ANSWER} document.activeElement?.setSelectionRange?.(999, 999);`);

const APP = 'baseline = before;', BLUR_APP = line('sdk.js', APP, `${APP} document.activeElement?.blur();`);
const NO_UNDO = line('controller.js', "undo: () => input.history('undo'),", 'undo: () => false,');
const NO_REDO = line('controller.js', "redo: () => input.history('redo'),", 'redo: () => false,');
const SILENT = line('sdk.js', 'const unsaved = () =>', 'const unsaved = () => false &&');
const DROPPED = { files: [['text-edit.js', 'if (!focused()) finish(false);', 'if (!focused()) close(false);'],
  ['text-edit.js', 'if (!wait(held)) finish(false);', 'if (!wait(held)) close(false);']] };
const EXTRA = line('text-edit.js', 'raw.slice(0, split) : raw, multiline)',
  "raw.slice(0, split) : raw, multiline) || (edit.continuation ? 'x' : '')");
const HALF = line('text-edit.js', 'cleanText(raw.slice(split), true)', "''");
const ONE_COLUMN = line('article-keys.js', 'try { run.push(', 'try { if (!run.preview) run.push(');
const PUT_BACK = line('controller.js', 'keys.finish(section, writable);', 'keys.finish(section, false);');
const FORM_KEPT = line('paragraph-editor.js', "=== 'Escape') finish();", "=== 'Escape') apply();");
const FIELD = line('block-inspector.js', 'if (submitting || !ready)', 'if (submitting || !ready || !explicit)');
const NOT_FOLLOWED = line('viewport-mount.js', 'resized && !pinned', 'false');
const NO_STEPS = line(STORE, 'const same = kept?.rev === draft.rev;', 'const same = false;');
const NOT_SENT = line(SHELL, 'if (!saved || (saving', 'if (saveState.hasError || !saved || (saving');
const NO_RETRY = line(SHELL,
  "retry.addEventListener('action', () => {", "retry.addEventListener('action', () => { return;");
const CLAIMED = line('sdk.js', 'const receipt = store ?', 'const receipt = store && !unconfirmed ?');
const DOUBTS = line('sdk.js', 'unconfirmed = false;\n      return', 'return');
const late = (/** @type {string} */ kind) => line(SHELL, 'setDraft(next, !isSave);', `setDraft(next, !isSave);
      if (kind === '${kind}' && !window.late) window.late = setTimeout(() =>
        el.apply({ op: 'patch-block', id: 'h1', set: { heading: 'wrong' } }, 'Late'), 300);`);

/** The same line for several cases. @param {object} broken @param {RegExp} wrong @param {string[]} names
 * @returns {[string, object, RegExp][]} */
const each = (broken, wrong, ...names) => names.map((name) => [name, broken, wrong]);
const twice = (/** @type {string} */ name) => [`${name}, page`, `${name}, app`];

const THEN = ['it is saved again', 'the author writes on', 'the author takes it back'];

/** The case, what is broken, and what the case must then say. @type {[string, object, RegExp][]} */
export const BREAKS = [
  ['writing on, answers after 300 ms, page', BLUR, /closed/],
  // Said for a moment between two saves, as when the next one doesn't start at once.
  ['writing on, answers after 1500 ms, page', { files: [
    [SHELL, 'if (!more) saveState.succeeded(', 'saveState.succeeded('],
    [SHELL, 'if (saving) return save(', 'if (saving) await new Promise((done) => setTimeout(done, 200));\n    '
      + 'if (saving) return save('],
  ] }, /too early/],
  ['writing on, no answer at all, page',
    line(STATE, "show(isSave ? 'Saving…' : ''", "show(isSave ? 'Not saved.' : ''"), /gives up/],
  ['writing on, someone else’s version, page', BLIND, /what is stored/],
  ['a letter is being composed when the answer comes, page', BLUR, /the page/],
  ['everything in the box selected when the save fails, page', line(SHELL, 'else saveState.failed(error, kind);',
    'else { saveState.failed(error, kind); document.activeElement?.setSelectionRange?.(999, 999); }'), /the page/],
  ['a move by key during a save, then words in the same paragraph, page',
    line('article-keys.js', 'writes.enqueue({ key: ev.key, group, id: ids[0], frame });', ''), /the page/],
  ['the host locks the page in the middle of a save, with a text open, page',
    line(SHELL, ANSWER, `${ANSWER} el.removeAttribute('readonly');`), /lifts the lock/],
  ['a save is answered while the form is open, page', CARET, /letters are lost/],
  ['a save is answered while a panel field is open, page', CARET, /letters are lost/],
  ['someone else’s version is told of while a text is open, page', BLIND, /written over/],
  ['an agent changes another paragraph while a text is open, page', BLIND, /written over/],
  ['a move sideways by key is held while a save starts and is answered, app',
    line('controller.js', 'if (request.core() && run.clear())', 'if (run.clear())'), /cut short/],
  ['another block is chosen with a text open, page',
    DROPPED, /letters are lost/],
  ['Undo after a reload that opens another page, at another number, page',
    line(STORE, 'const same = kept?.rev === draft.rev;', 'const same = Boolean(kept);'), /other page/],
  ['Undo after the newer version is loaded, page',
    line('controller.js', 'reset(); host.onRender();', 'epoch += 1; host.onRender();'), /old page|the page/],
  ['Undo after a save that nobody confirmed, page', line(STATE, "unsaved ||= kind === 'save';", 'unsaved = false;'),
    /leaving does not ask/],
  ['Undo after a save that nobody confirmed, app', line('sdk.js',
    "if (kind === 'save' && error.unconfirmed) unconfirmed = true;", ''), /leaving does not ask|all is saved/],
  ['Copy my edit takes a text that is open, page', line('standalone-conflict.js',
    'unsavedText(el.section, hooks.saved()?.section)', 'unsavedText(hooks.saved()?.section)'), /left out/],
  ...each(BLIND, /written over/, ...['stored', 'not stored'].flatMap((was) => THEN.flatMap((next) =>
    twice(`an answer is lost, the page was ${was}, someone else saves, and ${next}`)))),
  ...each(BLUR, /closed/, 'writing on, an answer at once, page',
    'writing on, answers after 300 ms, in a narrow window, page'),
  ...each(BLUR_APP, /closed|lost|the page/, 'writing on, an answer at once, app',
    'writing on, answers after 300 ms, app',
    'writing on, answers after 1500 ms, app', 'writing on, answers after 300 ms, in a narrow window, app',
    'a letter is being composed when the answer comes, app', 'a save is answered while the form is open, app',
    'another paragraph is chosen during a save, app', 'writing on in a new paragraph that is itself being saved, app',
    'Undo during a save, then words in an open text when the answer comes, app'),
  ...each(SILENT, /leaving does not ask/, 'writing on, saves that fail with 500, app',
    'writing on, saves that are refused with 422, app', 'writing on, a connection that breaks, app',
    'writing on, no answer at all, app', 'the host locks the page in the middle of a save, with a text open, app'),
  ['writing on, someone else’s version, app', BLIND, /what is stored/],
  ['everything in the box selected when the save fails, app', line('sdk.js',
    "if (kind === 'save' && error.unconfirmed)",
    "document.activeElement?.setSelectionRange?.(999, 999); if (kind === 'save' && error.unconfirmed)"), /the page/],
  ...each(NO_UNDO, /Undo|the page/, ...twice('Undo during a save takes the last step at once'),
    ...twice('Undo in the bar can be pressed during a save'), ...twice('Undo after a save that failed'),
    ...twice('Undo during a save, then words in another paragraph'), 'Undo in the bar with a text open, app'),
  ['Undo takes back a Reset, all of it, page', line(SHELL, 'save(kept.section,', 'save(saved.section,'), /the page/],
  ...each(NO_REDO, /Redo takes something else/,
    ...twice('one Undo and one Redo for each paragraph written during saves')),
  ...each(NO_STEPS, /the page/, 'Undo after a reload of the same page, page',
    'Undo after a reload, for words written during saves, page'),
  ...each(line('sdk.js', "if (kind === 'save' && error.unconfirmed)", "if (kind === 'save')"), /nothing to lose/,
    'Undo after a save that is refused, which is refused too, app'),
  ...each(EXTRA, /the page/, ...twice('Enter twice and Escape during a save leave nothing behind')),
  ...each(HALF, /the page/,
    ...twice('Enter in the middle, and writing on in the second half while it is saved')),
  ...each(line('text-edit.js', "if (ev.key === 'Escape') {", "if (ev.key === 'Home') return void ev.preventDefault();\n"
    + "    if (ev.key === 'Escape') {"), /the page/, ...twice('Home during a save, and words in front')),
  ['a move by key during a save, then words in the same paragraph, app',
    line('article-keys.js', 'writes.enqueue({ key: ev.key, group, id: ids[0], frame });', ''), /the page/],
  ...each(ONE_COLUMN, /cut short/, ...twice('a move sideways by key with nothing to save'),
    'a move sideways by key is held while a save starts and is answered, page'),
  ...each(PUT_BACK, /cut short/, ...twice('a block lifted with Space with nothing to save'),
    'a block lifted with Space is held while a save starts and is answered, app'),
  ...each(FORM_KEPT, /the page/, ...twice('Escape in the form throws its words away')),
  ...each(DROPPED, /letters are lost/, 'Compact is pressed with a text open, app',
    'a width is pressed with a text open, app',
    'the email preview is pressed with a text open, page', 'another block is chosen with a text open, app'),
  ...each(FIELD, /the page|letters are lost/, 'another block is chosen with a panel field open, page',
    'the email preview is pressed with a panel field open, page'),
  ...each(NOT_FOLLOWED, /never follows/, ...twice('the layout follows the window once the text is closed')),
  ...each(late('load'), /the page/, 'keys pressed while the newer version is on its way, page',
    'words waiting in a panel field when the newer version is loaded, page'),
  ...each(NOT_SENT, /what is stored|the page/,
    'an answer is lost, the page was not stored, and the author writes on, page'),
  ...each(NOT_SENT, /nothing to lose/,
    'an answer is lost, the page was not stored, and the author takes it back, page'),
  ...each(NO_RETRY, /what is stored/,
    'an answer is lost, the page was not stored, and it is saved again, page'),
  ...each(CLAIMED, /what is stored/, 'an answer is lost, the page was not stored, and the author writes on, app',
    'an answer is lost, the page was not stored, and it is saved again, app'),
  ...each(DOUBTS, /nothing to lose/, 'an answer is lost, the page was not stored, and the author takes it back, app'),
  ...each(line('canvas-input.js', 'if (!isRovingKey(ev.key)) return false;', 'return false;'), /keys are held/,
    'the arrow keys go from block to block on a locked page, app'),
  ...each(late('save'), /old words come back/, 'keys pressed after + Block was given up, page'),
  // The first page is not let go of, and its answer sets a number on every editor there is.
  ['a save’s answer comes after another page is opened, app', { files: [
    ['sdk.js', 'pending.throwIfAborted();\n        saved = receipt;', 'saved = receipt;'],
    ['sdk.js', APP, `${APP} for (const each of document.querySelectorAll('bp-agility')) each.rev = saved.rev;`],
  ] }, /the page/],
];
