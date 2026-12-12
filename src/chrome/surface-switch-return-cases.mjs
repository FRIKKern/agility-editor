import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setTimeout as pause } from 'node:timers/promises';
import { mountSurfaceSwitch } from './surface-switch.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const figures = ['First seal', 'Second seal', 'Third seal'].map((caption, index) => ({
  id: `image-${index}`, type: 'figure', caption, src: 'data:image/png;base64,AAAA',
}));
const section = (blocks) => ({ id: 'story', type: 'section', blocks });

/** @param {import('node:test').TestContext} t */
export async function backToDifference(t) {
  for (const key of ['email', 'tui']) {
    await t.test(key, { timeout: 15000 }, async () => {
      const { window } = new JSDOM('<nav></nav><main><div id="editor"><p data-slot="agility-block" tabindex="0"></p>'
        + '</div><aside></aside><div id="inspector"></div></main>');
      try {
        const { document } = window;
        const $ = (selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
        const { bar, previews, sync } = mountSurfaceSwitch($('nav'), $('aside'), $('#editor'), null, $('#inspector'));
        const region = previews[key].region;
        const list = region.querySelector('[data-slot=agility-surface-differences] ul');
        const show = (index) => /** @type {HTMLElement} */ (list.children[index].querySelector('[data-slot=button]'));
        const status = $('[data-slot=agility-surface-status]');
        const parity = $('[data-slot=agility-surface-parity]');
        const heading = region.querySelector('[data-slot=agility-surface-differences] h3');
        const back = () => $('[data-slot=agility-difference-return] [data-slot=button]').click();
        const settled = async () => {
          const end = Date.now() + 5000;
          while (parity.hasAttribute('aria-busy') && Date.now() < end) await pause(5);
          assert.equal(parity.hasAttribute('aria-busy'), false, 'the parity comparison settled');
          await Promise.resolve();
        };
        bar.querySelector('ui-segmented-control').dispatchEvent(new window.CustomEvent('valuechange', {
          detail: { value: key },
        }));
        await Promise.resolve();
        sync(section(figures), undefined);
        await settled();
        assert.equal(list.children.length, 3);

        const leave = (index = 1) => {
          // The click can arrive without focusing the button, as it does in some browsers.
          const button = show(index);
          button.click();
          assert.equal(region.hidden, true);
          assert.equal(document.activeElement, $('#editor p'));
          return button;
        };
        const original = leave();
        back();
        await settled();
        assert.equal(document.activeElement, original);

        leave();
        sync(section(figures.map((block) => ({ ...block, caption: `New ${block.caption}` }))), undefined);
        back();
        await settled();
        assert.equal(document.activeElement, show(1));
        assert.equal(original.isConnected, false);

        // Both surfaces list the same starter-word finding. Remember its row in the preview that opened it.
        const starter = { id: 'title', type: 'heading', level: 1, heading: 'Write a heading' };
        sync(section([...figures, starter]), undefined);
        await settled();
        assert.equal(list.children.length, 4);
        leave(3);
        sync(section(figures), undefined);
        back();
        await settled();
        assert.equal(document.activeElement, show(2), 'when the last row goes away, focus the preceding row');

        leave();
        sync(section([figures[0], figures[2]]), undefined);
        back();
        await settled();
        assert.equal(document.activeElement, show(1), 'the next difference takes the old row’s place');
        assert.match(status.textContent, /nearest difference/);
        assert.equal(status.getAttribute('aria-live'), 'polite');

        leave();
        sync(section([]), undefined);
        back();
        await settled();
        assert.equal(document.activeElement, heading);
        assert.match(status.textContent, /No differences are listed.*Differences from Web/);
        assert.equal(list.children.length, 0);

        sync(section(figures), undefined);
        await settled();
        leave();
        sync({ ...section(figures), unreadable() {} }, undefined);
        back();
        await settled();
        assert.equal(document.activeElement, heading);
        assert.match(status.textContent, /Differences from Web/);
        assert.equal(list.children.length, 0);
      } finally { window.close(); }
    });
  }
}
