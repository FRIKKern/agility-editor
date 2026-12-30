import { deepEqual, doesNotThrow, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { FAILED_NEXT, mountPreviewRegion } from './preview-region.js';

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
