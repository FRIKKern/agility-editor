// @ts-nocheck
// Lab only: is the page scrolled when the reviewed version mounts, and what does it write on the editor's bar?
import { test } from 'node:test';
import { EDITOR, writer } from '../test-support/pinned-tools.mjs';

const SPY = `window.__log = [];
new MutationObserver((_, seen) => {
  if (!document.querySelector('.details')) return;
  seen.disconnect();
  document.body.style.minHeight = '4000px';
  scrollTo({ top: 500, behavior: 'instant' });
  window.__log.push('scrolled to ' + scrollY);
  new MutationObserver((all) => {
    for (const { target, oldValue } of all) if (target.matches('[data-slot=agility-bar], bp-agility ui-toolbar')) {
      window.__log.push(target.localName + ' at scroll ' + scrollY + ': ' + target.getAttribute('style'));
    }
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style'], attributeOldValue: true });
}).observe(document, { childList: true, subtree: true })`;

for (const look of [[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]]) {
  test(`opened at ${look[0]}`, { timeout: 60000 }, async (t) => {
    const me = await writer(t, look);
    await me.send('Page.navigate', { url: 'about:blank' });
    await me.wait("location.href === 'about:blank'");
    await me.send('Page.addScriptToEvaluateOnNewDocument', { source: SPY });
    await me.send('Page.navigate', { url: new URL('/', me.server.url).href });
    await me.wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false && !!${EDITOR}.section`);
    await me.settle();
    console.log(`OPEN ${look[0]} ${JSON.stringify(await me.evaluate('window.__log'))}`);
  });
}
