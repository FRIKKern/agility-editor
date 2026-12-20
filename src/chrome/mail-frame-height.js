// How tall the email frame is: as tall as its email, from MIN_HEIGHT to MAX_HEIGHT. The frame's sandbox runs no
// script and gives it an opaque origin, so the editor can neither read the email's height nor be told it. Instead
// the editor lays the same document out a second time in a copy that nobody sees: a closed shadow root at the
// sheet's width, holding the frame's body under the frame's body style.
//   inert        the copy is hidden, inert and aria-hidden: it takes no pointer, no focus and no screen reader.
//   runs nothing the HTML passed validateMailHtml (fixed tables, text, links and images, inline styles of its own),
//                and is parsed by DOMParser, which loads and runs nothing.
//   images       when blocked only the local attachments have a src, so no requests are made. With "Load
//                images" it loads only what the frame's policy lets the frame load (https: and the editor's own
//                origin), with no referrer, so it learns each image's height. Until each has loaded or failed,
//                the frame keeps its height and then changes it once. A load or error event stays in the shadow root.
// A long email still scrolls inside the frame, from the frame's old fixed height: a link within the email (Back to
// the top) can scroll only the frame, as the sandbox keeps the email from scrolling the editor's page.

export const MIN_HEIGHT = 120;
export const MAX_HEIGHT = 720;

/** @param {string} src @param {string} base @param {string} origin the editor's own http(s) origin, or '' */
function allowed(src, base, origin) {
  if (!URL.canParse(src, base)) return false;
  const url = new URL(src, base);
  return url.protocol === 'https:' || (!!origin && url.origin === origin);
}

/** @param {Document} doc @param {string} bodyStyle @param {(height: number) => void} onHeight */
export function createMailMeasure(doc, bodyStyle, onHeight) {
  const host = doc.createElement('div');
  host.inert = true;
  host.setAttribute('aria-hidden', 'true');
  host.setAttribute('style', 'position: absolute; top: 0; left: 0; height: 0; overflow: hidden;' +
    ' visibility: hidden; pointer-events: none; contain: layout paint style;');
  const root = host.attachShadow({ mode: 'closed' });
  // The frame's root: the browser's default text, and nothing inherited from the editor.
  const page = doc.createElement('div');
  // A scroll container, so its scrollHeight counts what reaches past the email's own box, such as a loaded image.
  page.setAttribute('style', 'all: initial; display: block; overflow: hidden; direction: ltr;');
  const body = doc.createElement('div');
  body.setAttribute('style', `display: block; ${bodyStyle}`);
  page.append(body);
  root.append(page);
  let shown = '';

  const height = () => {
    // An image still loading measures 0 px tall: wait for it, so the frame changes height once and not twice.
    if ([...body.getElementsByTagName('img')].some((image) => image.hasAttribute('src') && !image.complete)) return 0;
    const drawn = Math.max(page.getBoundingClientRect().height, page.scrollHeight);
    return drawn ? Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(drawn))) : 0;
  };
  const report = () => {
    const next = height();
    if (next) onHeight(next);
  };
  const Observer = doc.defaultView?.ResizeObserver;
  const observer = Observer && new Observer(report);
  observer?.observe(page);
  // An image that loads past the email's box changes no box size the observer sees.
  for (const type of ['load', 'error']) root.addEventListener(type, report, true);

  /** Lay out `srcdoc` at `width` px and return its height, or 0 while the copy is not drawn or an image
   * in it is still loading.
   * @param {string} srcdoc the frame's document @param {number} width @param {boolean} images */
  function measure(srcdoc, width, images) {
    host.style.width = `${width}px`;
    if (srcdoc !== shown) {
      shown = srcdoc;
      const View = doc.defaultView;
      const parsed = new (View?.DOMParser ?? DOMParser)().parseFromString(srcdoc, 'text/html');
      const origin = /^https?:/.test(View?.location?.protocol ?? '') ? View?.location?.origin ?? '' : '';
      for (const img of parsed.querySelectorAll('img')) {
        const src = img.getAttribute('src') ?? '';
        if (!src.startsWith('data:image/') && (!images || !allowed(src, doc.baseURI, origin))) {
          img.removeAttribute('src');
        }
        img.setAttribute('referrerpolicy', 'no-referrer');
      }
      body.replaceChildren(...[...parsed.body.childNodes].map((node) => doc.importNode(node, true)));
    }
    return height();
  }

  return { element: host, measure, destroy: () => observer?.disconnect() };
}
