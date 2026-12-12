import { deepEqual, doesNotThrow, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { FAILED_NEXT, NO_BLOCKS, NO_WORDS, mountPreviewRegion } from './preview-region.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const section = (heading) => ({ id: 'story', type: 'section', blocks: [{ id: 'title', type: 'heading', heading }] });

/**
 * A dock and a stand-in preview kind whose panel shows the heading of the section it was last handed.
 * @param {{ build?: () => void, show?: () => void }} [faults] throw from building or syncing the panel
 */
function setup({ build = () => {}, show = () => {} } = {}) {
  const { document } = new JSDOM('<!doctype html><div class="details"></div>').window;
  const dock = /** @type {Element} */ (document.querySelector('.details'));
  /** @type {unknown[]} */ const calls = [];
  let builds = 0;
  const kind = {
    label: 'Sample preview',
    failed: 'Could not build the sample preview for the saved page.',
    createPanel(/** @type {Document} */ doc) {
      builds++;
      build();
      const element = doc.createElement('section');
      element.setAttribute('aria-label', 'Sample panel');
      return {
        element,
        sync(/** @type {{ section: any }} */ state) {
          calls.push(state);
          if (state) show();
          element.textContent = state?.section?.blocks[0].heading ?? '';
        },
      };
    },
  };
  return { document, dock, calls, kind, builds: () => builds };
}

test('a hidden region named by its heading joins the dock and builds nothing until opened', () => {
  const { dock, kind, builds } = setup();
  const preview = mountPreviewRegion(dock, kind, 'sample');
  preview.sync(section('Saved'));
  const { region, heading } = preview;
  deepEqual([region.localName, region.id, region.hidden, dock.lastElementChild === region], ['section', 'sample',
    true, true]);
  deepEqual([heading.localName, heading.id, heading.tabIndex, heading.textContent],
    ['h2', 'sample-heading', -1, 'Sample preview']);
  equal(region.getAttribute('aria-labelledby'), 'sample-heading');
  deepEqual([region.children[1].localName, region.children[1].getAttribute('role'), region.children[1].textContent],
    ['p', 'status', '']);
  equal(builds(), 0);
});

test('opens on the last synced copy, with the region alone naming it', () => {
  const { dock, kind, builds } = setup();
  const preview = mountPreviewRegion(dock, kind, 'sample');
  const draft = section('Accepted');
  preview.sync(section('First'));
  preview.sync(draft);
  draft.blocks[0].heading = 'Unsaved';
  preview.setOpen(true);
  const panel = /** @type {HTMLElement} */ (preview.region.lastElementChild);
  deepEqual([panel.textContent, panel.hidden, panel.hasAttribute('aria-label'), builds()],
    ['Accepted', false, false, 1]);
  preview.setOpen(false);
  preview.setOpen(true);
  equal(panel.textContent, 'Accepted', 'reopening shows the saved copy, not the later edit');
  preview.sync(section('Saved while open'));
  equal(panel.textContent, 'Saved while open');
  preview.setOpen(false);
  preview.sync(section('Saved while closed'));
  equal(panel.textContent, 'Saved while open', 'a closed region waits until it opens');
  preview.setOpen(true);
  deepEqual([panel.textContent, builds()], ['Saved while closed', 1]);
});

test('a section it cannot copy shows a note, clears the panel and never throws', () => {
  const { dock, kind, calls } = setup();
  const preview = mountPreviewRegion(dock, kind, 'sample');
  preview.sync(section('Before'));
  preview.setOpen(true);
  const panel = /** @type {HTMLElement} */ (preview.region.lastElementChild);
  doesNotThrow(() => preview.sync({ ...section('Broken'), read() {} }));
  deepEqual([preview.region.children[1].textContent, panel.hidden, panel.textContent, calls.at(-1)],
    [`${kind.failed} ${FAILED_NEXT}`, true, '', undefined], 'the failed section leaves no stale preview behind');
  preview.sync(section('Recovered'));
  deepEqual([preview.region.children[1].textContent, panel.hidden, panel.textContent], ['', false, 'Recovered']);
});

test('a panel that cannot be built or synced shows a note and never throws', () => {
  const fail = () => { throw new Error('cannot preview'); };
  for (const faults of [{ build: fail }, { show: fail }]) {
    const { dock, kind } = setup(faults);
    const preview = mountPreviewRegion(dock, kind, 'sample');
    doesNotThrow(() => preview.sync(section('Saved')));
    doesNotThrow(() => preview.setOpen(true));
    equal(preview.region.children[1].textContent, `${kind.failed} ${FAILED_NEXT}`);
    doesNotThrow(() => preview.sync(section('Again')));
    equal(preview.region.children[1].textContent, `${kind.failed} ${FAILED_NEXT}`);
  }
});

test('several previews in one document use distinct region and heading IDs', () => {
  const { dock, kind } = setup();
  const ids = ['first', 'second'].map((id) => mountPreviewRegion(dock, kind, id))
    .map(({ region, heading }) => [region.id, heading.id, region.getAttribute('aria-labelledby')]);
  deepEqual(ids, [['first', 'first-heading', 'first-heading'], ['second', 'second-heading', 'second-heading']]);
});

test("a panel's controls go right under the heading's note and hide with it; the host's rows follow the panel",
  () => {
    const { document, dock, kind } = setup();
    let fault = false;
    const controls = document.createElement('div');
    const build = kind.createPanel;
    kind.createPanel = (doc) => {
      const panel = build(doc);
      return { ...panel, controls, sync: (state) => { if (fault && state) throw new Error('x'); panel.sync(state); } };
    };
    const preview = mountPreviewRegion(dock, kind, 'sample');
    const notes = document.createElement('section');
    preview.region.append(notes);
    preview.sync(section('Saved'));
    preview.setOpen(true);
    const [heading, note, ...rest] = /** @type {HTMLElement[]} */ ([...preview.region.children]);
    const panel = rest[1];
    deepEqual([heading, note.getAttribute('role'), ...rest], [preview.heading, 'status', controls, panel, notes]);
    deepEqual([controls.hidden, panel.hidden, panel.textContent], [false, false, 'Saved']);
    fault = true;
    preview.sync(section('Broken'));
    deepEqual([controls.hidden, panel.hidden, note.textContent], [true, true, `${kind.failed} ${FAILED_NEXT}`]);
    deepEqual([panel.nextElementSibling, notes.hidden], [notes, false]);
    fault = false;
    preview.sync(section('Again'));
    deepEqual([controls.hidden, panel.hidden, preview.region.children[2]], [false, false, controls]);
  });

test('a preview that cannot be built says so in the error style, says what to do, and shows no error text', () => {
  const { dock, kind } = setup({ show: () => { throw new Error('TypeError: rows[3] is undefined'); } });
  const preview = mountPreviewRegion(dock, kind, 'sample');
  preview.sync(section('Saved'));
  preview.setOpen(true);
  const note = /** @type {HTMLElement} */ (preview.region.children[1]);
  equal(note.textContent, 'Could not build the sample preview for the saved page. Saving is not affected. Undo your '
    + 'last change or keep editing; the preview tries again after each save.');
  equal(note.style.color, 'var(--bark-danger-text)');
  ok(!preview.region.textContent.includes('rows[3]'), 'no error text');
  preview.sync({ id: 'story', type: 'section', blocks: [] });
  deepEqual([note.textContent, note.style.color], [NO_BLOCKS, ''], 'an empty page is not an error');
});

test('an empty page says there is nothing to preview yet and how to start, with no empty frame', () => {
  const { dock, kind } = setup();
  const preview = mountPreviewRegion(dock, kind, 'sample');
  preview.sync(section('Saved'));
  preview.setOpen(true);
  const panel = /** @type {HTMLElement} */ (preview.region.lastElementChild);
  preview.sync({ id: 'story', type: 'section', blocks: [] });
  const note = () => preview.region.querySelector('[role=status]')?.textContent;
  deepEqual([note(), panel.hidden], ['Nothing to preview yet. This page has no blocks: use Start again on the '
    + 'canvas to bring back the starting blocks.', true]);
  preview.sync({ id: 'story', type: 'section', blocks: [{ id: 'title', type: 'heading', heading: ' ' }] });
  deepEqual([note(), panel.hidden], ['Nothing to preview yet. Add words or a picture to a block on the canvas, and '
    + 'they show here once saved.', true]);
  equal(NO_WORDS, note());
  preview.sync(section('Back'));
  deepEqual([note(), panel.hidden, panel.textContent], ['', false, 'Back']);
});

test("the host's rows go after the panel's own preview, leave it while the panel hides, and keep focus", () => {
  const { document, dock, kind } = setup();
  const build = kind.createPanel;
  /** @type {HTMLElement} */ let sheet;
  kind.createPanel = (doc) => {
    const { element } = build(doc);
    sheet = doc.createElement('div');
    element.append(sheet, doc.createElement('section'));
    return { element, after: sheet, sync: (state) => { sheet.textContent = state?.section?.blocks[0].heading ?? ''; } };
  };
  const preview = mountPreviewRegion(dock, kind, 'sample');
  const rows = document.createElement('section');
  const show = rows.appendChild(document.createElement('span'));
  show.tabIndex = 0;
  preview.region.append(rows);
  preview.sync(section('Saved'));
  preview.setOpen(true);
  const panel = /** @type {HTMLElement} */ (preview.region.lastElementChild);
  deepEqual([...panel.children].map((node) => node.localName), ['div', 'section', 'section']);
  equal(sheet.nextElementSibling, rows);
  show.focus();
  preview.setOpen(true);
  preview.sync(section('Again'));
  equal(document.activeElement, show);
  preview.sync({ id: 'story', type: 'section', blocks: [] });
  deepEqual([panel.hidden, panel.nextElementSibling, rows.hidden], [true, rows, false]);
  preview.sync(section('Back'));
  equal(sheet.nextElementSibling, rows);
});
