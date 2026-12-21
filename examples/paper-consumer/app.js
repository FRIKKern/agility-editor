import { mountAgilityEditor, portableParagraph } from '@agility/editor';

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

const status = document.querySelector('[role=status]');
const save = document.querySelector('#save'), reopen = document.querySelector('#reopen');
try {
  const config = await (await fetch('/config')).json();
  // The local server replaces this marker only for the configured draft's query and mutation.
  const options = config ? { barkpark: { ...config, origin: location.origin, token: () => 'paper' } } : { section };
  const paper = await mountAgilityEditor(document.querySelector('main'), options);
  const scope = config ? 'Barkpark draft' : 'In memory';
  let timer;
  function report(state, message) {
    status.dataset.state = state;
    status.textContent = scope + ' · ' + message;
  }
  function schedule() {
    clearTimeout(timer);
    if (save.disabled) return;
    reopen.disabled = paper.dirty;
    if (!reopen.disabled) return report('saved', 'Saved');
    report('dirty', 'Unsaved changes');
    timer = setTimeout(() => {
      if (paper.editing) schedule();
      else run(paper.save, 'Saved');
    }, 350);
  }
  async function run(action, message) {
    clearTimeout(timer);
    save.disabled = reopen.disabled = true;
    report('pending', action === paper.save ? 'Saving…' : 'Opening…');
    try {
      await action();
      report('saved', message);
    } catch (error) {
      report('error', error.message);
      return;
    } finally {
      save.disabled = false;
      reopen.disabled = paper.dirty;
    }
    // A completed request may have acknowledged an earlier snapshot.
    if (paper.dirty) schedule();
  }
  paper.editor.addEventListener('bp-agility:ops', schedule);
  paper.editor.select([paper.editor.section.blocks[0]?.id].filter(Boolean));
  save.disabled = reopen.disabled = false;
  save.addEventListener('click', () => run(paper.save, 'Saved'));
  reopen.addEventListener('click', () => run(paper.reopen, 'Reopened'));
  report('ready', 'Ready');
} catch (error) {
  status.dataset.state = 'error';
  status.textContent = error.message;
}
