import { final } from './final.mjs';
// The bar and the header as an author meets them: at rest, one block chosen, two chosen, just after a move, and further
// down the page, at 1440 and 390, light and dark. Each picture has the controls' places beside it, in the .txt.
const ROWS = `[...document.querySelectorAll('.top, .top nav, .top nav > *, .top nav > * > *, .top nav > * > * > *, [data-slot=agility-bar],'
  + '[data-slot=agility-bar] > *, [data-slot=agility-bar] [data-slot=button], [data-slot=agility-bar] [role=radio],'
  + '[data-slot=agility-bar] [data-slot=select-trigger], [data-slot=agility-canvas]')].filter((el) =>
  el.getBoundingClientRect().height).map((el) => { const r = el.getBoundingClientRect(); return (el.id || el.dataset.slot
  || el.localName) + ' "' + (el.childElementCount ? '' : el.textContent.trim().slice(0, 24)) + '" ' + [r.left, r.top,
  r.width, r.height].map((n) => Math.round(n * 10) / 10).join(','); }).join('\\n  ')`;
const visit = (scheme) => async (me) => {
  await me.tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await me.open('/');
  const see = async (what) => { await me.see(`${scheme}-${what}`); };
  await see('at-rest');
  await me.log(`ROWS\n  ${await me.evaluate(ROWS)}`);
  await me.evaluate(`document.querySelector('[data-slot=agility-canvas] [data-block-id]').focus()`);
  const ids = await me.evaluate(`[...document.querySelectorAll('[data-slot=agility-canvas] [data-block-id]')].length`);
  await me.log(`${ids} blocks`);
  await me.key('Enter'); await me.key('Escape');
  await see('one-chosen');
  await me.key('Alt+ArrowDown');
  await me.wait(400);
  await see('after-a-move');
  await me.key('Control+z');
  await me.evaluate(`(() => { const b = document.querySelectorAll('[data-slot=agility-canvas] [data-block-id]');
    b[1].focus(); })()`);
  await me.key('Enter'); await me.key('Escape'); await me.key('Shift+ArrowDown');
  await see('two-chosen');
  await me.key('Escape'); await me.key('Escape');
  await me.evaluate('document.activeElement?.blur()');
  await me.wheel(300);
  await see('scrolled-300');
  await me.log(`bar at ${await me.evaluate(`document.querySelector('[data-slot=agility-bar]')
    .getBoundingClientRect().top + ' scrolled ' + scrollY + ' of ' + (document.documentElement.scrollHeight - innerHeight)`)}`);
  await me.click('View', { role: 'button' }); await see('view-open-scrolled');
  await me.key('Escape'); await me.evaluate('scrollTo(0, 0)');
  for (const name of ['Email', 'Terminal', 'Web']) { await me.click(name, { role: 'radio' }); await me.wait(700);
    if (name !== 'Web') await see(name); }
  await me.click('View', { role: 'button' }); await see('view-open');
  await me.click('On', { role: 'radio' }); await me.click((await me.evaluate('innerWidth')) < 600 ? '430 px' : '768 px'); await see('view-two-on');
  await me.key('Escape'); await see('view-two-on-closed');
  await me.click('View', { role: 'button' }); await me.click('Your own text');
  await me.click('Text 40% longer'); await me.key('Escape'); await see('view-test-text-closed');
  await me.click('More', { role: 'button' }); await see('more-open'); await me.key('Escape');
  await me.log(`ROWS\n  ${await me.evaluate(ROWS)}`);
  await me.log(`sideways ${await me.evaluate('document.documentElement.scrollWidth - innerWidth')}`);
};
// The longest result a check gives: a skipped heading, a dead link and pictures without words, on every surface.
const result = (scheme) => async (me, { url }) => {
  await me.tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  const at = new URL('/api/draft', url), draft = await (await fetch(at)).json(), { section } = draft;
  const { wide, compact } = section.layout.frames;
  section.blocks.find((b) => b.type === 'action').href = '#nowhere';
  for (let i = 0; i < 12; i++) {
    section.blocks.push(i % 2 ? { id: `n${i}`, type: 'action', label: `Go ${i}`, href: `#gone-${i}` }
      : { id: `n${i}`, type: 'callout', tone: 'metric', title: `${i} %`, text: 'of the boats' });
    wide.places[`n${i}`] = { area: [10 + i, 5, 11 + i, 21] }; compact.places[`n${i}`] = { area: [30 + i, 1, 31 + i, 9] };
  }
  const put = await fetch(at, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(draft) });
  await me.log(`put ${put.status} ${(await put.text()).slice(0, 200)}`);
  await me.open('/');
  await me.click('Check page', { role: 'button' });
  for (let i = 0; i < 60; i++) { await me.wait(1000);
    if (!/^(Not checked yet|Checking)/.test(await me.evaluate(`document.querySelector('#proof-state').textContent`))) break; }
  await me.log(`result: ${await me.evaluate(`document.querySelector('[data-slot=agility-surface-parity]').innerText`)}`);
  await me.evaluate('scrollTo(0, 0)');
  await see0(me, `${scheme}-longest-result`);
};
const see0 = (me, what) => me.see(what);
// 200 % text on a phone: at rest, one chosen, View open.
const large = async (me) => {
  await me.tab.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
  await me.open('/');
  await me.see('large-at-rest'); await me.log(`ROWS\n  ${await me.evaluate(ROWS)}`);
  await me.click('View', { role: 'button' }); await me.see('large-view-open');
  await me.key('Escape'); await me.wheel(600); await me.see('large-scrolled');
};
const surfaces = (scheme) => async (me) => {
  await me.tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await me.open('/'); await me.see(`${scheme}-start-page`);
  await me.evaluate(`document.querySelector('[data-slot=agility-canvas] [data-block-id]').focus()`);
  await me.key('Alt+ArrowDown'); await me.wait(900); await me.see(`${scheme}-an-ordinary-move`);
  await me.key('Control+z'); await me.wait(700); await me.see(`${scheme}-undone`);
  for (const name of ['Email', 'Terminal']) { await me.click(name, { role: 'radio' }); await me.wait(900); await me.see(`${scheme}-${name}`); }
};
const rest = (scheme) => async (me) => {
  await me.tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await me.open('/'); await me.see(`${scheme}-at-rest`);
  await me.log(`ROWS\n  ${await me.evaluate(ROWS)}`);
  await me.click('View', { role: 'button' }); await me.click('On', { role: 'radio' }); await me.key('Escape');
  await me.see(`${scheme}-view-on`);
};
export const stories = Object.fromEntries([1440, 1000, 900, 390].flatMap((width) => (width === 1000 ? ['light'] : ['light', 'dark'])
  .map((scheme) => [`rest-${width}-${scheme}`, { width, play: rest(scheme) }])).concat([
  ['result-1440', { width: 1440, play: result('light') }], ['result-390', { width: 390, play: result('light') }]]));
