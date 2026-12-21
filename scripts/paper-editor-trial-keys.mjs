// Round three: what a paragraph limited to italic and link does with shortcuts for other blocks, with typed Markdown,
// with characters straight after a link, and with one redo too many. It reports; it does not judge.
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { keyboard, openEditor } from '../test-support/dev-editor-tab.mjs';
import { ID, serve, VOCABULARY } from './paper-editor-trial.mjs';
import { PAGE } from './paper-editor-trial-page.mjs';

const ALT = 1, CTRL = 2, META = 4, SHIFT = 8, WORDS = 'A lamp should light the page.';
const HREFS = ['#top', '/guide', 'https://example.com/a?b=c#d', 'mailto:post@example.com', 'tel:+4712345678'];

test('shortcuts, typed Markdown, link ends and stored addresses', { timeout: 150000 }, async (t) => {
  const { server, url } = await serve();
  t.after(() => server.close());
  const tab = await openEditor(t, 1440, 'light'), { evaluate, send } = tab, { press } = keyboard(tab);
  const T = (code) => evaluate(`window.trial.${code}`);
  const say = (what, value) => t.diagnostic(`keys, ${what}: ${JSON.stringify(value)}`);
  await evaluate(`(async () => {
    window.BP_PAPER_EDITOR_NO_INJECT = true;
    const script = document.createElement('script');
    script.src = ${JSON.stringify(url)};
    await new Promise((done, fail) => { script.onload = done; script.onerror = fail; document.head.append(script); });
  })()`);
  await evaluate(`(${PAGE})(${JSON.stringify(ID)}, ${JSON.stringify(VOCABULARY)})`);
  const mount = async (runs, from, to = from) => {
    await T(`mount('bp-paper-canvas', ${JSON.stringify(runs)})`);
    await T('el.focusSelection()');
    if (from !== undefined) await T(`select(${from}, ${to})`);
    await sleep(60);
  };
  const live = async () => (await T('el.recoverySnapshot()')).blocks;
  const type = async (words) => { for (const c of words) await press(c); await sleep(80); };
  // A key with its real code, so a layout-independent shortcut is met too.
  const chord = async (key, code, windowsVirtualKeyCode, modifiers) => {
    const event = { key, code, windowsVirtualKeyCode, modifiers };
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
    await sleep(80);
  };

  const same = [], changed = [];
  const chords = [['ArrowUp', 'ArrowUp', 38, SHIFT], ['ArrowDown', 'ArrowDown', 40, SHIFT]];
  for (const n of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) for (const extra of [SHIFT, ALT]) {
    chords.push([String(n), `Digit${n}`, 48 + n, extra]);
  }
  for (const c of 'cehksux') for (const extra of [SHIFT, ALT]) {
    chords.push([extra === SHIFT ? c.toUpperCase() : c, `Key${c.toUpperCase()}`, c.toUpperCase().charCodeAt(0), extra]);
  }
  for (const mod of [CTRL, META]) for (const [key, code, number, extra] of chords) {
    await mount([{ text: 'One' }], 0, 3);
    const before = await live();
    await chord(key, code, number, Number(mod) | Number(extra));
    const after = await live(), name = `${mod === CTRL ? 'Ctrl' : 'Cmd'}+${extra === ALT ? 'Alt' : 'Shift'}+${key}`;
    if (JSON.stringify(before) === JSON.stringify(after)) same.push(name); else changed.push([name, after]);
  }
  say('shortcuts that change nothing', same);
  say('shortcuts that change the paragraph', changed);

  for (const words of ['# x', '### x', '- x', '* x', '+ x', '1. x', '> x', '[] x', '[ ] x', '**bold** x', '__bold__ x',
    '*it* x', '_it_ x', '`code` x', '==mark== x', '~~gone~~ x', '--- x', '``` x', '| a | b |', '$$x$$ x', ':) x',
    '->x', '[a](https://example.com) x', '[[a]] x', '/x', '@x', '#x']) {
    await mount([{ text: '' }]);
    await type(words);
    const blocks = await live();
    say(`typed ${words}`, [blocks.length === 1 && JSON.stringify(blocks[0].content ?? []) === JSON.stringify(
      [{ type: 'text', value: words }]) ? 'as typed' : blocks]);
  }
  const LINK = [{ text: 'See ' }, { text: 'lamp', href: 'https://example.com/lamp' }];
  for (const words of ['.', ', on', 's', ')', '!', '…', ' on', 'é']) {
    await mount([...LINK, { text: '' }], 8);
    await type(words);
    say(`"${words}" straight after a link`, (await live())[0].content);
  }
  await mount([...LINK, { text: ' now' }], 4);
  await type('x');
  say('a letter straight before a link', (await live())[0].content);

  // Cmd+Shift+Z arrives as "z" from some keyboards and "Z" from others.
  for (const [mod, name] of [[META, 'Cmd'], [CTRL, 'Ctrl']]) for (const key of ['z', 'Z']) {
    await mount([{ text: WORDS }], 6);
    await type(' oil');
    await sleep(600);
    await press('z', CTRL);
    await sleep(60);
    const seen = [(await T('words()'))[0]];
    for (let i = 0; i < 3; i++) {
      await chord(key, 'KeyZ', 90, Number(mod) | SHIFT);
      seen.push((await T('words()'))[0]);
    }
    say(`${name}+Shift with key ${key}, undo then three redos`, seen);
  }
  for (const href of HREFS) {
    await mount([{ text: 'See ' }, { text: 'lamp', href }], 0);
    await type('x');
    say(`stored address ${href}`, (await live())[0].content);
  }
  await mount([{ text: 'One\ntwo' }], 3);
  say('a stored line break', [await live(), await T('html()')]);
});
