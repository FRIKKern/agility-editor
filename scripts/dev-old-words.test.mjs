// In Chrome: one click in an old heading, paragraph, quote or caption, or two in an old button, puts the caret in the
// words that stand there, and the next letter goes in with them. test/old-words.test.mjs has every shape.
import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { until } from '../test-support/look-tab.mjs';
import { editor, node, openPage, OPTIONS } from '../test-support/one-click-page.mjs';

const OLD = [
  { id: 'title', type: 'heading', level: 1, text: 'A year at the bathhouse' },
  { id: 'part', type: 'heading', level: 2, content: 'Warm water from the harbour' },
  { id: 'body', type: 'paragraph', content: 'The doors close at nine.' },
  { id: 'said', type: 'quote', content: 'I come here every morning.', attribution: 'The keeper' },
  { id: 'photo', type: 'figure', src: '/media/start-shape.png', alt: 'A boat', text: 'The pier in May' },
  { id: 'go', type: 'action', href: 'https://example.org', text: 'See the hours' },
].map((block, i) => ({ ...block, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));

test('a click in old words opens them, and a letter is added to them', OPTIONS, async (t) => {
  const { click, mouse, state, evaluate, paint, send } = await openPage(t, 1440, { blocks: OLD });
  for (const { id, type, ...block } of OLD) {
    const key = 'content' in block ? 'content' : 'text', old = /** @type {any} */ (block)[key];
    const at = await evaluate(`(async () => { const all = ${node(id)}.querySelectorAll('figcaption, a, p, h1, h2');
      const range = document.createRange();
      range.selectNodeContents(all[0]);
      all[0].scrollIntoView({ block: 'center', behavior: 'instant' });
      await new Promise(requestAnimationFrame);
      const r = range.getClientRects()[0];
      return { x: r.left + r.width / 2, y: (r.top + r.bottom) / 2 }; })()`);
    if (type === 'action') {
      await mouse('mouseMoved', at);
      for (const clickCount of [1, 2]) {
        await mouse('mousePressed', { ...at, clickCount }, 1);
        await mouse('mouseReleased', { ...at, clickCount });
      }
    } else await click(at);
    const now = await until(state, (/** @type {any} */ s) => s.open);
    deepEqual([now.id, now.value], [id, old]);
    await evaluate(`document.activeElement.setSelectionRange(${old.length}, ${old.length}); true`);
    await send('Input.insertText', { text: '!' });
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await until(() => evaluate(`!document.querySelector('[data-slot=agility-text]') && !${editor}.readOnly`), Boolean);
    await paint();
    const [stored, drawn] = await evaluate(`[${editor}.section.blocks.find((b) => b.id === '${id}'),
      ${node(id)}.textContent]`);
    const own = { heading: 'heading', paragraph: 'text', quote: 'content', figure: 'caption', action: 'text' }[type];
    deepEqual(stored[own], `${old}!`);
    if (key === 'text' && type === 'heading') deepEqual(stored.text, `${old}!`, 'Barkpark reads this one');
    deepEqual(drawn.includes(`${old}!`), true, drawn);
  }
});
