// Round two of the trial, for <bp-paper-canvas> only: its undo beside Agility's, formatting it does not know, its own
// hidden shortcuts, pasted blocks, a link set while another field has focus, and the first load on a slow line.
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { keyboard, openEditor } from '../test-support/dev-editor-tab.mjs';
import { ID, serve, VOCABULARY } from './paper-editor-trial.mjs';
import { PAGE } from './paper-editor-trial-page.mjs';

const KIND = 'bp-paper-canvas', CTRL = 2, ALT = 1, SHIFT = 8, WORDS = 'A lamp should light the page.';
const EDITOR = `document.querySelector('bp-agility')`;

async function start(t) {
  const { server, url } = await serve();
  t.after(() => server.close());
  const tab = await openEditor(t, 1440, 'light', undefined, process.env.AGILITY_EVIDENCE_DIR);
  const T = (code) => tab.evaluate(`window.trial.${code}`);
  const say = (what, value) => t.diagnostic(`round two, ${what}: ${JSON.stringify(value)}`);
  const load = () => tab.evaluate(`(async () => {
    window.BP_PAPER_EDITOR_NO_INJECT = true;
    const start = performance.now(), script = document.createElement('script');
    script.src = ${JSON.stringify(url)};
    await new Promise((done, fail) => { script.onload = done; script.onerror = fail; document.head.append(script); });
    return Math.round(performance.now() - start);
  })()`);
  const install = () => tab.evaluate(`(${PAGE})(${JSON.stringify(ID)}, ${JSON.stringify(VOCABULARY)})`);
  const mount = async (content, stored) => {
    await T(`mount('${KIND}', ${JSON.stringify(content)}, ${JSON.stringify(stored)})`);
    await T('el.focusSelection()');
    await sleep(60);
  };
  const live = () => T('el.recoverySnapshot()');
  return { ...tab, T, say, load, install, mount, live, press: keyboard(tab).press };
}

test('its undo beside Agility\'s', { timeout: 60000 }, async (t) => {
  const { evaluate, T, say, load, install, mount, live, press, shot } = await start(t);
  await load();
  await install();
  const page = () => evaluate(`(() => { const e = ${EDITOR};
    const at = (id) => e.section.blocks.find((b) => b.id === id);
    return [at('h1').heading, at('${ID}'), e.canRedo(), e.rev]; })()`);
  say('page at first', await page());
  await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Changed' } }, 'Heading')`);
  await sleep(300);
  const before = await page();
  await mount([{ text: WORDS }]);
  await T('select(6)');
  await sleep(60);
  for (const c of ' oil') await press(c);
  await sleep(450);
  say('while it is open and typed in, page unchanged', JSON.stringify(await page()) === JSON.stringify(before));
  const depth = async () => [(await T('words()'))[0], await T(`el.can('undo')`), await T(`el.can('redo')`)];
  say('typed', await depth());
  for (const [name, keys] of /** @type {const} */ ([['undo', 2], ['redo', 10]])) for (let i = 1; i < 4; i++) {
    await press(keys & SHIFT ? 'Z' : 'z', keys);
    await sleep(60);
    say(`${name} ${i}`, await depth());
  }
  say('the page after them', await page());
  say('undo keys the page saw', await T(`keys.filter(([k]) => /z/i.test(k))`));
  await T('select(2, 6)');
  await sleep(60);
  await press('i', CTRL);
  await sleep(60);
  await shot('round-two-no-controls');
  say('controls it draws', await T('chrome()'));
  say('live content without a save', await live());
  // The host's own save: one op into Agility's history, then two undos there.
  await T('el.remove()');
  await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: '${ID}', set: { text: 'Saved from the box' } }, 'Text')`);
  await sleep(300);
  for (const n of [1, 2]) {
    await evaluate(`${EDITOR}.undo()`);
    await sleep(300);
    say(`after Agility's undo ${n}`, await page());
  }
});

test('unknown formatting, hidden shortcuts, pasted blocks and a link from another field', {
  timeout: 60000,
}, async (t) => {
  const { evaluate, T, say, load, install, mount, live, press, send } = await start(t);
  await load();
  await install();
  await mount([{ text: 'x' }], [{ type: 'text', value: 'Plain ' }, { type: 'strong', children: [{ type: 'text',
    value: 'bold' }] }, { type: 'text', value: ' small', marks: [{ type: 'smallcaps' }] },
  { type: 'text', value: ' end' }]);
  await T('select(2)');
  await sleep(60);
  await press('q');
  await sleep(450);
  say('stored bold and an unknown mark, one key typed', await T('ops'));

  for (const [name, key, modifiers] of [['Mod+Shift+M', 'M', CTRL | SHIFT], ['Mod+P', 'p', CTRL], ['Mod+D', 'd', CTRL],
    ['Mod+Alt+C', 'c', CTRL | ALT], ['Mod+E', 'e', CTRL], ['Mod+U', 'u', CTRL]]) {
    await mount([{ text: WORDS }]);
    await T('select(2, 6)');
    await sleep(60);
    await press(/** @type {string} */ (key), /** @type {number} */ (modifiers));
    await sleep(450);
    say(String(name), [await T('el.sourceMode'), await live(), await T('keys'), await T('chrome()')]);
  }
  for (const [name, html] of [['a heading and a list', '<h2>Title</h2><ul><li>One</li><li>Two</li></ul>'],
    ['a table', '<table><tr><td>One</td><td>Two</td></tr></table>'],
    ['a table between words', '<p>Before</p><table><tr><td>One</td><td>Two</td></tr></table><p>After</p>'],
    ['a quote', '<blockquote>Said</blockquote>'],
    ['code', '<pre><code>let a = 1</code></pre>'],
    ['a picture', '<p>Seen <img src="https://example.com/a.png" alt="Alt words"> here</p>']]) {
    await mount([{ text: WORDS }]);
    await T('select(2)');
    await sleep(60);
    await T(`paste(${JSON.stringify(html)}, 'plain fallback')`);
    await sleep(450);
    say(`paste ${name}`, [(await live()).blocks, await T('chrome()')]);
  }

  await mount([{ text: WORDS }]);
  await T('select(2, 6)');
  await sleep(60);
  await press('k', CTRL);
  await evaluate(`(() => { const field = document.createElement('input');
    document.body.append(field); field.focus(); })()`);
  await sleep(100);
  say('link set from another field', [await T(`el.toggleMark('link', { href: 'javascript:alert(1)' })`),
    await T(`el.toggleMark('link', { href: 'https://example.com/lamp' })`), await T('el.state()'),
    (await live()).blocks, await evaluate('document.activeElement.className'), await T('caret()')]);
  await press('ArrowRight');
  for (const c of ' and on') await press(c);
  say('typing on after the link', (await live()).blocks);
  await mount([{ text: 'See' }]);
  await T('select(3)');
  await sleep(60);
  for (const c of ' example.com and on') await press(c);
  say('a typed address', (await live()).blocks);

  // Enter that accepts a Japanese candidate must not split the paragraph.
  await mount([{ text: WORDS }]);
  await T('select(2)');
  await sleep(60);
  await send('Input.imeSetComposition', { text: 'にほん', selectionStart: 3, selectionEnd: 3 });
  const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 229 };
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...enter });
  await send('Input.insertText', { text: '日本' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });
  await sleep(450);
  say('Enter during Japanese input', (await live()).blocks);
});

test('the first load on a slow line', { timeout: 60000 }, async (t) => {
  const { send, say, load } = await start(t);
  await send('Network.enable');
  for (const [name, mbit, latency] of [['fast 4G', 9, 60], ['slow 4G', 1.6, 150]]) {
    // The page server sends no gzip, so the line is widened by the bundle's gzip ratio (3.3).
    const rate = Number(mbit) * 1e6 / 8 * 3.3;
    await send('Network.setCacheDisabled', { cacheDisabled: true });
    await send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: rate,
      uploadThroughput: rate });
    say(`load ms on ${name}`, await load());
  }
});
