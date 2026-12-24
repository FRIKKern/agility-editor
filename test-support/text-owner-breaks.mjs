// One changed line for each text-owner case that passes, and what the case then says (scripts/text-owner-proof.mjs).
export const SHELL = 'standalone-shell.js', STATE = 'standalone-save-state.js', STORE = 'standalone-history-store.js';
const ANSWER = 'el.rev = draft.rev;';
/** @param {string} file @param {string} find @param {string} put */
export const line = (file, find, put) => ({ files: /** @type {[string, string, string][]} */ ([[file, find, put]]) });
export const BLIND = { blind: true };
const BLUR = line(SHELL, ANSWER, `${ANSWER} document.activeElement?.blur();`);
export const CARET = line(SHELL, ANSWER, `${ANSWER} document.activeElement?.setSelectionRange?.(999, 999);`);

const APP = 'baseline = before;', BLUR_APP = line('sdk.js', APP, `${APP} document.activeElement?.blur();`);
const NO_UNDO = line('controller.js', "undo: () => input.history('undo'),", 'undo: () => false,');
const NO_REDO = line('controller.js', "redo: () => input.history('redo'),", 'redo: () => false,');
const SILENT = line('sdk.js', 'const unsaved = () =>', 'const unsaved = () => false &&');
export const DROPPED = { files: [['text-edit.js', 'if (!focused()) finish(false);', 'if (!focused()) close(false);'],
  ['text-edit.js', 'if (!wait(held)) finish(false);', 'if (!wait(held)) close(false);']] };
const EXTRA = line('text-edit.js', 'raw.slice(0, split) : raw, multiline)',
  "raw.slice(0, split) : raw, multiline) || (edit.continuation ? 'x' : '')");
const HALF = line('text-edit.js', 'cleanText(raw.slice(split), true)', "''");
const ONE_COLUMN = line('article-keys.js', 'try { run.push(', 'try { if (!run.preview) run.push(');
const PUT_BACK = line('controller.js', 'keys.finish(section, writable);', 'keys.finish(section, false);');
const FORM_KEPT = line('paragraph-editor.js', "=== 'Escape') close();", "=== 'Escape') finish();");
/** The form closes as if its words were in the page. */
export const FORM_DROPPED = line('paragraph-editor.js', 'if (!flow.edit(block.id, value()))', 'if (false)');
const FIELD = line('block-inspector.js', 'if (submitting || !change)', 'if (submitting || !change || !explicit)');
const NOT_FOLLOWED = line('viewport-mount.js', 'resized && !pinned', 'false');
const FOR_THIS = 'if (!kept || kept.lost || kept.mark === markOf(draft))';
const NO_STEPS = line(STORE, FOR_THIS, 'if (!kept || kept.lost)');
const ANY_PAGE = line(STORE, 'const next = isNext(', 'if (kept) return kept;\n    const next = isNext(');
const NOT_SENT = line(SHELL, 'if (!saved || (saving', 'if (saveState.hasError || !saved || (saving');
const NO_RETRY = line(SHELL,
  "retry.addEventListener('action', () => {", "retry.addEventListener('action', () => { return;");
const CLAIMED = line('sdk.js', 'const receipt = store ?', 'const receipt = store && !unconfirmed ?');
const DOUBTS = line('sdk.js', '      unconfirmed = false;\n', '');
const late = (/** @type {string} */ kind) => line(SHELL, 'setDraft(next, !isSave);', `setDraft(next, !isSave);
      if (kind === '${kind}' && !window.late) window.late = setTimeout(() =>
        el.apply({ op: 'patch-block', id: 'h1', set: { heading: 'wrong' } }, 'Late'), 300);`);

/** The same line for several cases. @param {object} broken @param {RegExp} wrong @param {string[]} names
 * @returns {[string, object, RegExp][]} */
export const each = (broken, wrong, ...names) => names.map((name) => [name, broken, wrong]);
export const twice = (/** @type {string} */ name) => [`${name}, page`, `${name}, app`];

/** The stored words are put back the next time a block is chosen. */
const back = (/** @type {string} */ file, /** @type {string} */ find, /** @type {string} */ el) => line(file, find,
  `${find} ${el}.addEventListener('bp-agility:select', () => { ${el}.values = structuredClone(saved.values);
      ${el}.section = structuredClone(saved.section); }, { once: true });`);
const REFUSED = ['a paragraph', 'a caption', 'a value from a field']
  .map((place) => `a word that is refused, in ${place}`);

/** The case, what is broken, and what the case must then say. @type {[string, object, RegExp][]} */
export const BREAKS = [
  ['writing on, answers one paragraph late, page', BLUR, /closed|no save is sent/],
  ['writing on, someone else’s version, page', BLIND, /what is stored/],
  ['a letter is being composed when the answer comes, page', BLUR, /the page/],
  ['the host locks the page in the middle of a save, with a text open, page',
    line(SHELL, ANSWER, `${ANSWER} el.removeAttribute('readonly');`), /lifts the lock/],
  ['another block is chosen with a text open, page',
    DROPPED, /letters are lost/],
  ['Undo after a reload that opens another page, at another number, page', ANY_PAGE, /other page/],
  ['Undo after a reload that opens another page, at the same revision number, page',
    line(STORE, FOR_THIS, 'if (kept?.rev || !kept)'), /other page.*stored/],
  ['a reload in the middle of Reset, page',
    line(STORE, '(next && sent.start && draft.start)', 'false'), /blames someone else/],
  ['Undo after the newer version is loaded, page',
    line('controller.js', 'reset(); host.onRender();', 'epoch += 1; host.onRender();'), /old page|the page/],
  ['Undo after a save that nobody confirmed, page', line(STATE, "unsaved ||= kind === 'save' || lost;",
    'unsaved = false;'),
    /leaving does not ask/],
  ['Undo after a save that nobody confirmed, app', line('sdk.js',
    "if (kind === 'save' && error.unconfirmed) unconfirmed = true;", ''), /leaving does not ask|all is saved/],
  // A text that closes takes the keys, and then nothing more is sent.
  ...each(BLUR, /closed|no save is sent/, 'writing on, an answer at once, page',
    'writing on, answers one paragraph late, in a narrow window, page'),
  ...each(BLUR_APP, /closed|lost|the page|no save is sent/, 'writing on, an answer at once, app',
    'writing on, answers one paragraph late, app',
    'writing on, answers three paragraphs late, app', 'writing on, answers one paragraph late, in a narrow window, app',
    'a letter is being composed when the answer comes, app', 'a save is answered while the form is open, app',
    'another paragraph is chosen during a save, app', 'writing on in a new paragraph that is itself being saved, app',
    'Undo during a save, then words in an open text when the answer comes, app'),
  ...each(SILENT, /leaving does not ask/, 'writing on, saves that fail with 500, app',
    'writing on, saves that are refused with 422, app', 'writing on, a connection that breaks, app',
    'writing on, no answer at all, app', 'the host locks the page in the middle of a save, with a text open, app'),
  ['writing on, someone else’s version, app', BLIND, /what is stored/],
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
  ...each(ONE_COLUMN, /cut short/, ...twice('a move sideways by key with nothing to save'),
    'a move sideways by key is held while a save is answered, page'),
  ...each(PUT_BACK, /cut short/, ...twice('a block lifted with Space with nothing to save'),
    'a block lifted with Space is held while a save is answered, app',
    'a block lifted with Space is held while the next save starts, app'),
  ...each(FORM_KEPT, /the page/, ...twice('Escape in the form throws its words away')),
  ...each(FORM_DROPPED, /letters are lost/, ...twice('Compact is pressed with the form open')),
  // Nothing draws the page then: the words are seen on it, and are nowhere else.
  ...each(FORM_DROPPED, /what is stored/, ...twice('another block is chosen with the form open')),
  ...each(line('back-to-text.js', 'endForm(canvas) && ctrl[side]()', 'ctrl[side]()'), /Undo takes something else/,
    ...twice('Undo in the bar with the form open')),
  ...each(line('composing.js', 'hasForm(canvas) || ', ''), /does not wait/,
    ...twice('the window goes from 1440 to 700 with the form open')),
  ...each(line('fit-frame.js', 'if (!endForm(host)) return false;', ''), /view changes anyway/,
    ...twice('Compact is pressed with an empty form')),
  ...each(line('paragraph-editor.js', 'if (event.isComposing || event.keyCode === 229) return;', ''),
    /form is closed/, ...twice('a letter is being composed in the form, and Escape gives it up')),
  ...each(line('canvas-input.js', '  putForm(canvas);\n', ''), /letters are lost/,
    ...twice('the canvas is drawn again with the form open')),
  ...each(DROPPED, /letters are lost/, 'Compact is pressed with a text open, app',
    'another block is chosen with a text open, app'),
  ...each(FIELD, /the page|letters are lost/, 'another block is chosen with a panel field open, page',
    'the email preview is pressed with a panel field open, page',
    'Canvas text shows longer words with a panel field open, page'),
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
  ...each(back(SHELL, 'if (isSave && runId) showProof(UNCHECKED);', 'el'), /the word is gone/,
    ...[...REFUSED, 'a word that is refused, in a list item'].map((name) => `${name}, page`)),
  ...each(back('sdk.js', "if (kind === 'save' && error.unconfirmed) unconfirmed = true;", 'editor'), /the word is gone/,
    ...REFUSED.map((name) => `${name}, app`)),
  ...each(line('bp-agility.js', '      keepRoom(canvas);\n', ''), /beside the button/,
    ...twice('a press on a panel control right after a save')),
  ['an app that saves after every change, app', line('sdk.js', 'saves.save(signal),',
    "request('save', signal),"), /what is stored.*a save is refused/],
  ['a save fails while the next one waits, app', line('save-turns.js', '(error) => over(false, error)',
    '() => { next?.end(answer); running = next = null; }'), /the wrong one hears.*what is stored/],
  ...each(late('save'), /old words come back/, 'keys pressed after + Block during a save, page'),
  // The first page is not let go of, and its answer sets a number on every editor there is.
  ['a save’s answer comes after another page is opened, app', { files: [
    ['sdk.js', 'pending.throwIfAborted();\n        saved = receipt;', 'saved = receipt;'],
    ['sdk.js', APP, `${APP} for (const each of document.querySelectorAll('bp-agility')) each.rev = saved.rev;`],
  ] }, /the page/],
];
