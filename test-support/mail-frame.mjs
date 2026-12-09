// The email a preview shows lives in a sandboxed frame. Tests read it from the frame's srcdoc, parsed inert (nothing
// in it loads or runs): the body holds the checked mail table, one <td> per block.

/** @param {Element} region a preview region or panel @returns {HTMLElement} */
export function mailBody(region) {
  const frame = region.querySelector('[data-slot=agility-mail-content] iframe');
  const { DOMParser } = /** @type {any} */ (region.ownerDocument.defaultView);
  return new DOMParser().parseFromString(frame?.getAttribute('srcdoc') ?? '', 'text/html').body;
}

/** The same body, as an expression a Chrome page evaluates. @param {string} [scope] the region's selector */
export const mailBodyIn = (scope = '#mail-preview') => 'new DOMParser().parseFromString(document.querySelector('
  + `${JSON.stringify(`${scope} [data-slot=agility-mail-content] iframe`)})?.getAttribute('srcdoc') ?? '',`
  + ` 'text/html').body`;

/** Each part of each block the email draws, in order: its words, or `img: <alt>` for a picture.
 * @param {Element} region */
export const mailLines = (region) => [...mailBody(region).querySelectorAll('td > :not(span)')]
  .map((node) => node.localName === 'img' ? `img: ${node.getAttribute('alt')}` : node.textContent ?? '');

/** An expression that resolves to a same-origin copy of the frame's document, laid out at the frame's width, so a
 * Chrome test can measure how the email renders (the sandboxed frame itself is closed to the page), or to null.
 * @param {string} [scope] the region's selector */
export const mailCopyIn = (scope = '#mail-preview') => `(async () => {
  const frame = document.querySelector(${JSON.stringify(`${scope} [data-slot=agility-mail-content] iframe`)});
  if (!frame?.getAttribute('srcdoc') || frame.closest('[hidden]')) return null;
  document.querySelector('iframe[data-mail-copy]')?.remove();
  const copy = Object.assign(document.createElement('iframe'), { srcdoc: frame.getAttribute('srcdoc') });
  copy.dataset.mailCopy = '';
  copy.style.cssText = 'position: absolute; inset: 0 auto auto 0; border: 0; visibility: hidden; height: 720px; '
    + 'width: ' + frame.style.width;
  const loaded = new Promise((done) => copy.addEventListener('load', done, { once: true }));
  document.body.append(copy);
  await loaded;
  return copy.contentDocument;
})()`;

/** Evaluate `expression` inside the one email frame on Chrome's DevTools `port`. The sandbox runs the frame in a
 * process of its own, so it is its own DevTools target: what it loaded, and how, can be read there. */
export async function inMailFrame(/** @type {number} */ port, /** @type {string} */ expression) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const frames = targets.filter(({ type, url }) => type === 'iframe' && url === 'about:srcdoc');
  if (frames.length !== 1) throw new Error(`${frames.length} email frames`);
  const socket = new WebSocket(frames[0].webSocketDebuggerUrl);
  try {
    await new Promise((done, reject) => Object.assign(socket, { onopen: done, onerror: reject }));
    const reply = await new Promise((done) => {
      socket.onmessage = (message) => done(JSON.parse(String(message.data)));
      socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    });
    return reply.result.result.value;
  } finally { socket.close(); }
}
