// The bar and the header as an author meets them: at rest, one block chosen, two chosen, just after a move, and further
// down the page, at 1440 and 390, light and dark. Each picture has the controls' places beside it, in the .txt.
const ROWS = `[...document.querySelectorAll('.top, .top nav, .top nav > *, .top nav > * > *, [data-slot=agility-bar],'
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
  await me.evaluate('scrollTo(0, 0)');
  for (const name of ['Width', 'More tools', 'View']) if (await me.where(name, { role: 'button' })) {
    await me.click(name); await see('tools-open'); break;
  }
  await me.log(`sideways ${await me.evaluate('document.documentElement.scrollWidth - innerWidth')}`);
};
export const stories = {
  'light-1440': { width: 1440, play: visit('light') }, 'dark-1440': { width: 1440, play: visit('dark') },
  'light-390': { width: 390, play: visit('light') }, 'dark-390': { width: 390, play: visit('dark') },
};
