import { mountAgilityEditor, mountPublishPanel, portableParagraph } from '@agility/editor';

const section = {
  type: 'section', id: 'paper',
  blocks: [
    { type: 'paragraph', id: 'intro', content: portableParagraph([
      { text: 'Our weekend guide to ' }, { text: 'the coast', href: 'https://example.org/coast' },
    ]) },
    { type: 'paragraph', id: 'summary', text: 'Select this paragraph to reuse the introduction.' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: {
      wide: { cols: 24, ref: true, places: { intro: { area: [1, 2, 4, 16] }, summary: { area: [4, 8, 7, 22] } } },
      compact: { cols: 8, pin: { by: 'owner', reason: 'Stack the paragraphs.' },
        places: { intro: { area: [1, 1, 4, 8] }, summary: { area: [4, 1, 7, 9] } } },
    },
  },
};

const status = document.querySelector('[role=status]'), goTo = document.querySelector('#go-to-fix');
const save = document.querySelector('#save'), reopen = document.querySelector('#reopen');
const main = document.querySelector('main');
const NOT_SAVED = 'Not saved. Your words are still here. ';
const CHANGED = 'This page changed elsewhere. Press Reopen to get the newer version.';
try {
  const config = await (await fetch('/config')).json();
  // The local server replaces this marker only for the configured draft's query and mutation.
  const options = config ? { barkpark: { ...config, origin: location.origin, token: () => 'paper' } } : { section };
  const paper = await mountAgilityEditor(main, options);
  const scope = () => !config ? 'In memory' : paper.published ? 'Published page' : 'Barkpark draft';
  let timer, rev, said;
  // `failed` stands until a save succeeds. `toFix` belongs to a saved page that can't be published yet.
  let failed = '', toFix, unconfirmed = false, waitUntil = 0;
  // Somebody else's version is in Barkpark. Nothing more is sent by itself, and nothing is called saved, until it is
  // opened. Save can only retry if no version was named and the store allows it.
  let theirs = false, blocked = false;
  // With somebody else's version there, the author may have undone it all: then no words are unsaved.
  const notSaved = () => Boolean(failed) && (!theirs || paper.unsaved);
  // Said once, when the first save has made a draft. As short as the lines before it, so that nothing below it moves.
  let drafted = paper.published && 'Saved, not published';
  // Counts edits, so a save knows whether the author wrote on while it was on its way.
  let edits = 0;

  function report(state, message, standing = '') {
    status.dataset.state = state;
    status.toggleAttribute('data-not-saved', notSaved());
    const text = scope() + ' · ' + message + (standing && '\n' + standing);
    if (status.textContent === text) return;
    // Lines that stand are read out once. A new count in them ("now 611") is shown without being read out again.
    const news = standing.replace(/\d+/g, '#');
    status.setAttribute('aria-live', news && news === said ? 'off' : 'polite');
    said = news;
    status.textContent = text;
  }
  function show(state, message) {
    if (notSaved()) return report(state, NOT_SAVED.trim(), failed);
    if (theirs && state !== 'pending') return report('error', CHANGED);
    report(state, message, toFix && 'This must be fixed before the page can be published:\n' + toFix.text);
  }
  // The page is all saved only when no open box holds words either.
  function settle(message) {
    if (paper.unsaved) show('dirty', 'Unsaved changes');
    else if (message === 'Saved' && paper.published) show('saved', 'No changes');
    else {
      show('saved', message === 'Saved' && drafted || message);
      if (message === 'Saved') drafted = false;
    }
  }
  function allowReopen() {
    // After a save nobody confirmed, Reopen is a way to see what Barkpark holds.
    reopen.disabled = paper.dirty || paper.typing;
  }
  function offer(blocks = []) {
    const held = goTo.contains(document.activeElement);
    goTo.hidden = !blocks.length;
    goTo.replaceChildren(...blocks.map(({ id, name }) => {
      const button = document.createElement('button');
      button.textContent = 'Go to ' + name;
      button.addEventListener('click', () => {
        if (paper.editor.focusBlock(id)) return;
        const gone = document.createElement('span');
        gone.tabIndex = -1;
        gone.setAttribute('role', 'status');
        gone.textContent = 'That block is no longer on the page.';
        button.replaceWith(gone);
        gone.focus();
      });
      return button;
    }));
    if (held) (goTo.querySelector('button') ?? status).focus();
  }
  function stopWaiting() {
    clearTimeout(timer);
    timer = undefined;
  }
  function schedule() {
    stopWaiting();
    if (save.disabled) return;
    allowReopen();
    if (theirs) return show('error');
    // After a save that was never confirmed, only a new answer can tell what Barkpark holds.
    if (!paper.dirty && !unconfirmed) {
      if (failed) offer(toFix?.blocks);
      failed = '';
      return settle('Saved');
    }
    show('dirty', 'Unsaved changes');
    wait();
  }
  // Barkpark may have asked for a pause. The next edit then waits for it, in one save. An open paragraph form is
  // waited for too, and the message stands meanwhile.
  function wait() {
    stopWaiting();
    timer = setTimeout(() => {
      timer = undefined;
      if (paper.editing) wait();
      else if (paper.dirty || unconfirmed) run(paper.save, 'Saved');
      else schedule();
    }, Math.max(350, waitUntil - Date.now()));
  }
  async function run(action, message, pressed = false) {
    const saving = action === paper.save;
    if (saving && theirs && (blocked || !pressed)) {
      show('error');
      if (pressed) status.focus(); // The words are there already, so the press is answered by going to them.
      return;
    }
    if (saving && paper.editing) {
      const lead = failed ? NOT_SAVED : paper.unsaved ? 'Unsaved changes. ' : '';
      report('error', lead + 'Apply or cancel the paragraph edit first, then save.', failed);
      return wait();
    }
    const waiting = timer !== undefined;
    stopWaiting();
    save.disabled = reopen.disabled = true;
    if (pressed && notSaved()) report('pending', NOT_SAVED + 'Trying again…');
    else show('pending', saving ? 'Saving…' : 'Opening…');
    const before = edits;
    let done = false, problem = '', hear = false;
    try {
      const draft = await action();
      // Reopening the same version doesn't fix it.
      if (saving || draft.rev !== rev) toFix = draft.toFix;
      rev = draft.rev;
      failed = '';
      unconfirmed = theirs = false;
      waitUntil = 0;
      offer(toFix?.blocks);
      done = true;
    } catch (error) {
      problem = error.message;
      if (saving) {
        const changed = error.name === 'DraftConflict';
        hear = Boolean(error.hear);
        // A save that fails in another way says nothing new about the version there.
        theirs = !hear && (theirs || changed);
        blocked = changed && Boolean(error.rev || error.reopen);
        failed = problem + (!changed ? '' : blocked ? ' Copy your words, then reload this page to get the newer version.'
          : ' Press Save to try again, or copy your words and reload this page to get the newer version.');
        unconfirmed = !hear && (unconfirmed || Boolean(error.unconfirmed));
        waitUntil = Date.now() + (error.retryAfter ?? 0) * 1000;
        offer(error.toFix?.blocks);
      }
    }
    save.disabled = false;
    allowReopen();
    if (done) {
      // A completed request may have acknowledged an earlier snapshot.
      if (paper.dirty) schedule();
      else settle(message);
      return;
    }
    // The page was published, and the author has undone it all meanwhile: nothing is left to save again.
    if (hear && !paper.unsaved) return schedule();
    if (saving) show('error');
    else if (notSaved()) {
      const why = failed.startsWith(problem) ? '' : ' ' + problem;
      report('error', NOT_SAVED + 'Could not reopen the page.' + why, failed);
    }
    else report('error', 'Could not reopen the page. Nothing was changed. ' + problem, theirs ? CHANGED : '');
    // What was written meanwhile was in no request. Without a new edit, nothing is sent again. When the page was
    // published, the next save makes a new draft: that waits until the author has read so, and writes or saves.
    if (edits !== before && !hear) schedule();
    // A Reopen that failed doesn't take the place of the save that was waiting.
    else if (!saving && waiting) wait();
  }
  document.defaultView.addEventListener('beforeunload', event => {
    if (!paper.unsaved) return;
    event.preventDefault();
    event.returnValue = true;
  });
  paper.editor.addEventListener('bp-agility:ops', () => {
    edits += 1;
    schedule();
  });
  // A box was typed in, or closed. An edit that waits to be saved has its own message.
  paper.editor.addEventListener('bp-agility:unsaved', () => {
    if (!paper.dirty && !unconfirmed) schedule();
    else if (!save.disabled) allowReopen();
  });
  if (config) {
    mountPublishPanel(paper, document.querySelector('#publish'), {
      // What was still to fix before a publish is fixed.
      onPublished() { toFix = undefined; offer(); settle('Published'); },
      checkFirst: 'This example has no Check page, so it can’t publish yet. What you last saved is in Barkpark.' });
  }
  paper.editor.select([paper.editor.section.blocks[0]?.id].filter(Boolean));
  save.disabled = reopen.disabled = false;
  save.addEventListener('click', () => run(paper.save, 'Saved', true));
  reopen.addEventListener('click', () => run(paper.reopen, 'Reopened'));
  report('ready', 'Ready');
} catch (error) {
  status.dataset.state = 'error';
  status.textContent = error.message;
}
