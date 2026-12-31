// Nine ways these tests once let a wrong page through, or would have stopped a right one. For each: what is changed,
// the case that must see it, and what it then says. Without words the case must pass: the page is right, only made in
// another way (scripts/text-owner-proof.mjs).
import { BLIND, CARET, DROPPED, FORM_DROPPED, line, SHELL, STATE, twice } from './text-owner-breaks.mjs';

/** @typedef {[point: string, what: string, names: string[], broken: object, wrong?: RegExp]} Nine */
const WATCH = 'const ledger = createFieldLedger();';
const inShell = (/** @type {string} */ code) => line(SHELL, WATCH, `${WATCH} ${code}`);
const page = (/** @type {string[]} */ ...names) => names.map((name) => `${name}, page`);
const PUT = 'putSaid(editor, [region,', PLACED = `const there = ${PUT}`;
const FAILED = 'else saveState.failed(error, kind);';
const JUMP = line(SHELL, FAILED, `else { saveState.failed(error, kind);
      document.activeElement?.setSelectionRange?.(999, 999); }`);
const KINDS = ['a text', 'the form', 'a panel field'];
const LOST = (/** @type {string} */ was) => ['it is saved again', 'the author writes on', 'the author takes it back']
  .flatMap((then) => twice(`an answer is lost, the page was ${was}, someone else saves, and ${then}`));

/** @type {Nine[]} */
export const NINE = [
  ['1', 'Backspace and Delete take nothing away', twice('a text that is typed back to what it was'), { dead: true },
    /not typed back/],
  ['1', 'Backspace and Delete take nothing away', twice('Compact is pressed with an empty form'), { dead: true },
    /not emptied/],
  ['1', 'a text counts as unsaved once it is touched', twice('a text that is typed back to what it was'),
    line('kept-text.js', '(box).value !== edit.words;', "(box).value !== edit.words || !('untouched' in box.dataset);"),
    /nothing to lose/],
  ['2', 'right: a save never makes the page read-only', page('Undo during a save takes the last step at once',
    'Undo in the bar can be pressed during a save', 'Undo during a save, then words in another paragraph',
    'Home during a save, and words in front', 'Enter twice and Escape during a save leave nothing behind',
    'words waiting in a panel field, and then Undo'), inShell(`Object.defineProperty(el, 'readOnly', {
      get: () => el.hasAttribute('readonly') || el.getAttribute('draft-saving') === 'load',
      set: (on) => { el.toggleAttribute('readonly', on); } });`)],
  ['3', 'the bar moves under the press', page(...['Compact is pressed', 'a width is pressed']
    .flatMap((what) => [`${what} with a text open`, `${what} with a panel field open`])),
    line(STATE, PLACED, `const there = false && ${PUT}`), /view does not change/],
  // On Agility's own page Undo is in the row at the top, so there the line must come over that row. Only the words of a
  // panel field are saved under the press: an open text keeps the caret until the click (test/undo-on-top.test.mjs).
  ['3', 'the row with Undo moves under the press', page('Undo in the bar with a panel field open'),
    line(STATE, PLACED, `Object.assign(region.style, { order: '-1', flex: '0 0 100%', margin: '0', lineHeight: '3' });
    doc.querySelector('.top').append(region);
    const there = false && ${PUT}`), /Undo takes something else/],
  ['3', 'right: the line about saving takes no room', page(...['Compact is pressed', 'a width is pressed',
    'Undo in the bar'].flatMap((what) => [`${what} with a text open`, `${what} with a panel field open`])),
    line(STATE, "region.style.whiteSpace = 'pre-line';", `region.style.cssText =
      'white-space:pre-line;position:fixed;inset:auto 0 0 auto;margin:0;pointer-events:none';`)],
  ['4', 'only the line under Publish request says that the page is locked', [
    ...twice('a lock while words are in a text'), 'a lock while words are in a panel field, page'],
    { files: [['host-attrs.js', 'tellLock(el);', ''], ['block-inspector-kept.js', 'waits && LOCKED,', '']] },
    /not told of the lock.*not told of the words/],
  ['4', 'a lock ends the leave warning for a panel field', page('a lock while words are in a panel field'),
    line('standalone-leave.js', 'const unsaved = () => words() || picture();',
      "const unsaved = () => !editor.hasAttribute('readonly') && (words() || picture());"),
    /leaving does not ask(?! once)/],
  ['5', 'a save that starts ends a move that is held', page(
    'a block lifted with Space is held while the next save starts',
    'a move sideways by key is held while the next save starts'), line(SHELL,
    'saving = kind;', 'saving = kind; el.readOnly = true; el.readOnly = false;'), /cut short/],
  ['5', 'an answer ends a move that is held',
    ['a move sideways by key is held while a save is answered, app'],
    line('controller.js', 'if (request.core() && !over && run.clear())', 'if (!over && run.clear())'), /cut short/],
  ['5', 'a save that starts ends a move that is held', [
    'a block lifted with Space is held while the next save starts, app',
    'a move sideways by key is held while the next save starts, app'],
    line('sdk.js', 'busy = new Promise(done => { over = done; });',
      'busy = new Promise(done => { over = done; }); editor.readOnly = true; editor.readOnly = false;'),
    /cut short/],
  ['6', 'the step that couldn’t be drawn is never sent', twice('the page can’t be drawn after a step'),
    line('controller.js', 'draw(host);', 'host.onRender();'),
    /not saved.*not told/],
  ['7.1', 'a save after a lost answer writes over whatever is there', [...LOST('stored'), ...LOST('not stored')],
    BLIND, /written over/],
  ['7.1', 'the page is written again although it was stored',
    twice('an answer is lost, the page was stored, and it is saved again'), BLIND, /written twice/],
  ['7.2', 'a save writes over someone else’s version', page(
    ...KINDS.map((kind) => `someone else’s version is told of while ${kind} is open`),
    'an agent changes another paragraph while a text is open',
    'an agent changes another paragraph while a panel field is open'), BLIND, /written over/],
  ['7.2', 'the agent’s step doesn’t wait for the form',
    page('an agent changes another paragraph while the form is open'),
    line('standalone-history.js', '${FORM} :is(input, textarea), ', ''), /not told/],
  ['7.2', 'the agent’s step doesn’t wait for a press in the form',
    page('an agent changes another paragraph while the form is open, and Apply is pressed slowly'),
    line('press-on.js', 'lost, true);\n  }, true);', 'lost, true);\n  });'), /not told/],
  ['7.2', 'nobody says that the page changed somewhere else', page(
    'someone else’s version is told of while a text is open',
    'an agent changes another paragraph while a text is open'),
    { files: [['standalone-request.js', 'This page changed somewhere else, so your last', 'Your last'],
      [SHELL, 'conflict.sync(saveState.conflicted, locked,', 'conflict.sync(false, locked,']] }, /not told/],
  ['7.2', 'the agent’s step is dropped',
    page('an agent changes another paragraph while a text is open that nobody writes in'),
    line('standalone-history.js', 'live.onmessage = ({ data }) => {', 'live.onmessage = ({ data }) => { return;'),
    /step does not come/],
  ['7.2', 'Undo doesn’t name the agent',
    page('an agent changes another paragraph while a text is open that nobody writes in'),
    line('controller.js', 'gesture(section, actor, [patch], { actor })', "gesture(section, 'Changed', [patch], {})"),
    /whose step/],
  ['7.3', 'the page gives up after half a second', page('writing on, no answer at all'),
    line(STATE, 'sent = isSave || !conflicted;', `sent = isSave || !conflicted;
      setTimeout(() => sent && show('Not saved.'), 500);`), /gives up/],
  ['7.3', 'the page never says that it saves', page('writing on, answers three paragraphs late'),
    line('save-words.js', "save: 'Saving…'", "save: ''"), /never says/],
  ['7.3', 'the app never says that it saves', ['writing on, answers three paragraphs late, app'],
    line('app.js', "saving ? 'Saving…'", "saving ? 'Wait'"), /never says/],
  // For a moment, as when the next save doesn't start at once.
  ['7.3', '“Saved” is said between two saves', page('writing on, answers three paragraphs late'), { files: [
    [SHELL, 'if (!more) saveState.succeeded(', 'saveState.succeeded('],
    [SHELL, 'if (saving) return save(', `if (saving) await new Promise((done) => setTimeout(done, 200));
    if (saving) return save(`]] }, /too early/],
  ['7.3', '“Saved” is said while a box holds words', ['writing on, answers three paragraphs late, app'],
    line('app.js', "if (paper.unsaved) show('dirty', 'Unsaved changes');\n    else if (message", 'if (message'),
    /too early/],
  ['7.4', 'the move is dropped', twice('a move by key during a save, then words in the same paragraph'),
    line('article-keys.js', 'writes.enqueue({ key: ev.key, group, id, frame });', ''), /the page/],
  ['7.4', 'the move is not in what is sent', page('a move by key during a save, then words in the same paragraph'),
    line('standalone-request.js', 'sendDraft(page.section, sent, ms)', `sendDraft(page.section, ((sent) => {
          sent.section?.blocks.sort((a, b) => a.id < b.id ? -1 : 1);
          return JSON.stringify(sent); })(JSON.parse(sent)), ms)`), /what is stored/],
  ['7.5', 'the caret is at the end afterwards',
    page('a save is answered while the form is open', 'a save is answered while a panel field is open'), CARET,
    /letters are lost/],
  ['7.5', 'the caret is at the end afterwards', page('someone else’s version is told of while a text is open'), JUMP,
    /letters are lost/],
  ['7.5', 'the selection is dropped', page('everything in the box selected when the save fails'), JUMP, /the page/],
  ['7.5', 'the selection is dropped', ['everything in the box selected when the save fails, app'], line('sdk.js',
    "if (kind === 'save' && error.unconfirmed)",
    "document.activeElement?.setSelectionRange?.(999, 999); if (kind === 'save' && error.unconfirmed)"), /the page/],
  ['8.1', 'a picture is put in the page that took the old one’s place',
    page('the page is replaced while a picture is being read'), { files: [
      ['picture-page.js', 'const mark = () => editor()?.[STANDALONE_HISTORY]?.().prepare;', 'const mark = () => 1;'],
      ['picture-jobs.js', 'place.page() === section ? place.find(id) : null;', 'place.find(id);']] },
    /lands in the new page/],
  ['8.2', 'Copy takes only what is stored', page('Copy my edit takes a text that is open'), line(
    'standalone-conflict.js', 'unsavedWords(el, stored(), typed())', 'unsavedWords(stored(), stored())'),
    /left out/],
  ['8.2', 'Copy leaves out forms and fields', page('Copy my edit takes a form that is open',
    'Copy my edit takes a panel field that can’t be applied'), line('standalone-conflict.js',
    'unsavedWords(el, stored(), typed())', 'unsavedWords(el, stored())'), /left out/],
  ['8.3', 'the press closes the text without its words', [...twice('Canvas text shows longer words with a text open'),
    'a width is pressed with a text open, app', 'the email preview is pressed with a text open, page'], DROPPED,
    /letters are lost/],
  ['8.3', 'the form is left behind', twice('Canvas text shows longer words with the form open'),
    line('viewport-mount.js', '    free: () => endForm(editor) || show(),\n', ''), /form is not applied/],
  ['8.3', 'the form is left behind', page('the email preview is pressed with the form open'),
    line('surface-switch.js', 'endForm(editor) ? choose(next) : syncBar()', 'choose(next)'), /form is not applied/],
  ['8.3', 'the press closes the form without its words', twice('a width is pressed with the form open'), FORM_DROPPED,
    /letters are lost/],
];
