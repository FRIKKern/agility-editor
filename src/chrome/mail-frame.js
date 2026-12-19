// The email as a reader's mail app draws it: the exact HTML that validateMailHtml passed (the hidden preheader, then
// what renderMailHtml returned), in a frame that can run, send or load nothing of its own.
//   sandbox=""   no scripts, no forms, no popups, no top navigation, and an opaque origin with no access to the
//                editor's page, storage or cookies.
//   CSP meta     default-src 'none': no fonts, frames, media or fetches. Inline styles only (the mail's own).
//                Images are blocked until the author asks, as most mail apps do: a remote image tells its host who
//                opened the message and when. "Load images" allows https: and the editor's own origin (where a
//                relative src resolves, as on the Web canvas), and nothing else.
//   referrer     no-referrer on the frame and in it, so a loaded image never learns the editor's address.
//   base target  links open a new window, which the sandbox refuses, except for jumps within this same document.
// The frame lays out at the sheet's real width (600 or 375 px) and is scaled down whole when the panel is narrower.
// It is as tall as its email (mail-frame-height.js).

import { validateMailHtml } from '../ops/mail-markup.js';
import { createMailMeasure, MIN_HEIGHT } from './mail-frame-height.js';

// The mail client's margin and font.
const BODY_STYLE = 'margin: 16px; font-family: system-ui, sans-serif; line-height: 1.4;';
const LINK_TAG = /<a(?=[\t\n\f\r />]|$)/gi;
const ATTR_NAME = /[\t\n\f\r /]*(=?[^\t\n\f\r /=>]+|=)/y;
const ATTR_VALUE = /[\t\n\f\r ]*=[\t\n\f\r ]*(?:\x22[^\x22]*(?:\x22|$)|\x27[^\x27]*(?:\x27|$)|[^\t\n\f\r >]+)/y;

/** A quote opens a value only after an equals sign. Move past each attribute once, even with a missing end quote.
 * @param {string} html */
function stripLinkTargets(html) {
  const parts = [];
  let kept = 0;
  while (LINK_TAG.exec(html)) {
    ATTR_NAME.lastIndex = LINK_TAG.lastIndex;
    for (let attr; (attr = ATTR_NAME.exec(html));) {
      ATTR_VALUE.lastIndex = ATTR_NAME.lastIndex;
      if (ATTR_VALUE.test(html)) ATTR_NAME.lastIndex = ATTR_VALUE.lastIndex;
      LINK_TAG.lastIndex = ATTR_NAME.lastIndex;
      if (attr[1].toLowerCase() !== 'target') continue;
      parts.push(html.slice(kept, attr.index));
      kept = LINK_TAG.lastIndex;
    }
  }
  return parts.length ? parts.join('') + html.slice(kept) : html;
}

/** @param {string} images the img-src sources, or '' to block every image */
export const mailFrameCsp = (images) =>
  `default-src 'none'; style-src 'unsafe-inline'; img-src ${images || "'none'"}; base-uri 'none'; form-action 'none'`;

// The sandbox cannot inherit BarkUI tokens. Resolve the card pair in the email's own scheme and pass only
// opaque computed colours through the body style, keeping the checked table intact.
/** @param {Document} doc @param {string} scheme */
function cardTokens(doc, scheme) {
  const probe = doc.createElement('span');
  probe.hidden = true;
  probe.style.colorScheme = scheme;
  probe.style.color = 'var(--ui-foreground)';
  // The dark mail canvas is lighter than Web's dark ground. Use a raised surface for a distinct card.
  probe.style.backgroundColor = scheme === 'dark' ? 'var(--bark-depth-3)' : 'var(--ui-muted)';
  doc.body.append(probe);
  try {
    if (!doc.defaultView) return '';
    const { color, backgroundColor } = doc.defaultView.getComputedStyle(probe);
    const opaque = /^rgb\(\d+, \d+, \d+\)$/;
    if (!opaque.test(color) || !opaque.test(backgroundColor)) return '';
    return ` --ui-mail-card: ${backgroundColor}; --ui-foreground: ${color};`;
  } finally {
    probe.remove();
  }
}

/** The document the frame shows: a client-like head, then the checked mail HTML, then the end tags.
 * @param {string} html @param {{ dark?: boolean, images?: string, doc?: Document }} [options] */
export function mailFrameDoc(html, { dark = false, images = '', doc } = {}) {
  // Foreign elements can have their own link behavior. Admit only the checked mail table.
  if (/<(?:svg|math)/i.test(html) || !validateMailHtml(html).ok) return '';
  const scheme = dark ? 'dark' : 'light';
  // Keep the sandbox's popup restriction in force if the mail allowlist ever admits link targets.
  const links = stripLinkTargets(html);
  // The renderer emits quoted hrefs and escapes angle brackets in text. In srcdoc, a bare fragment resolves
  // against the embedding page's URL, so spell out the frame URL as well as overriding the default target.
  const body = links.replace(/<a href=\x22(#[^\x22]*)\x22/g, '<a href="about:srcdoc$1" target="_self"');
  const tokens = doc && body.includes('data-block-type="callout"') ? cardTokens(doc, scheme) : '';
  return '<!doctype html><html><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${mailFrameCsp(images)}">` +
    `<meta name="referrer" content="no-referrer"><meta name="color-scheme" content="${scheme}">` +
    `<base target="_blank"></head><body style="${BODY_STYLE}${tokens}">${body}</body></html>`;
}

/** The img-src sources "Load images" allows: https: and the editor's own http(s) origin. @param {Document} doc */
export function imageSources(doc) {
  const origin = doc.defaultView?.location?.origin ?? '';
  return /^https?:\/\//.test(origin) && !origin.startsWith('https:') ? `https: ${origin}` : 'https:';
}

const RINGLESS = { outline: '', outlineOffset: '' }, BARE = { ...RINGLESS, maxHeight: '', overflowY: '' };
// Room for the ring, 2px with a 2px gap, and some ground: the dock's scroll padding (preview-dock.js).
const RING_ROOM = 8;

/** @param {Document} doc @param {HTMLElement} region the named region the email is drawn in */
export function createMailFrame(doc, region) {
  const stage = doc.createElement('div');
  stage.dataset.slot = 'agility-mail-stage';
  stage.setAttribute('style', 'position: relative; width: 100%; overflow: hidden; contain: paint;' +
    ' outline: 1px solid var(--ui-border);');
  const frame = doc.createElement('iframe');
  frame.setAttribute('sandbox', '');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('style', 'position: absolute; top: 0; left: 0; border: 0;' +
    ` height: ${MIN_HEIGHT}px; transform-origin: 0 0;`);
  let width = 0;
  /** @param {number} height */
  const setHeight = (height) => {
    frame.style.height = `${height}px`;
    // Reserve the scaled height in layout before the observer runs, using the stage's fractional width.
    stage.style.aspectRatio = width ? `${width} / ${height}` : '';
  };
  const copy = createMailMeasure(doc, BODY_STYLE, setHeight);
  stage.append(frame, copy.element);
  region.append(stage);
  // A frame is no Tab stop of its own: Chrome takes Tab into the email's links, and past an email without one. So
  // the region takes the stop while it shows an email, with the name a screen reader reads; Tab goes on through the
  // email's links, in order, and then to the editor's next control. A ring shows while focus is anywhere in it:
  // the stage clips a ring on the frame, and the email draws a link's ring at the email's scale.
  const win = doc.defaultView;
  // The ring a BarkUI control draws, a 2px edge in --ui-ring-border, 2px off the email. The region draws the email
  // with light colours in either scheme (ADR 0010), but its ring lies on the page: the colour is the page's.
  const pageRing = () => {
    const host = region.parentElement ?? region, was = host.style.outlineColor;
    host.style.outlineColor = 'var(--ui-ring-border)';
    const color = win?.getComputedStyle(host).outlineColor;
    host.style.outlineColor = was;
    return { outline: `2px solid ${color}`, outlineOffset: '2px' };
  };
  // Tab from the region into the email's link puts the editor's focus on its body for a moment, before the window
  // blurs. Clearing the fit then let the region grow to its full height around the link, and the box cut its ring
  // (pull request 575). So while focus is on the body the fit stays and the ring goes, and a moment later focus is
  // checked again: by then it is in the email, or it has really left, as a click on the page's empty ground leaves it.
  // On a slow machine focus can take longer than that to reach the email, and Shift+Tab can enter the email without
  // the region's focus: so focus found in the region fits it again, and any later look cancels the pending one.
  let pending;
  /** @param {boolean} [again] */
  const look = (again) => {
    clearTimeout(pending);
    const at = doc.activeElement, passing = !again && at === doc.body, inside = region.contains(at);
    Object.assign(region.style, inside ? pageRing() : passing ? RINGLESS : BARE);
    if (inside) fitRegion();
    if (passing) pending = setTimeout(() => look(true), 250);
  };
  const ring = () => setTimeout(look);
  for (const type of ['focusin', 'focusout']) region.addEventListener(type, ring);
  // Focus moving into the sandboxed email, or out of it, blurs or focuses the editor's window: no element hears it.
  for (const type of ['blur', 'focus']) win?.addEventListener(type, ring);
  // Docked over the canvas, the preview scrolls in a box that can be shorter than the email: 175 px for a 541 px
  // email at 1440 px with 200 % text and the sheet pinned. Focused there, the region stood mostly out of the box,
  // its foot or its top cut and its middle under what follows. While focus is in it, it is no taller than the box,
  // and whole in it, and scrolls the email itself; the arrow keys scroll it too.
  function fitRegion() {
    for (let box = region.parentElement; box && win; box = box.parentElement) {
      if (!/auto|scroll/.test(win.getComputedStyle(box).overflowY)) continue;
      const room = box.clientHeight - 2 * RING_ROOM;
      if (region.offsetHeight > room) Object.assign(region.style, { maxHeight: `${room}px`, overflowY: 'auto' });
      const shown = region.getBoundingClientRect(), { top, bottom } = box.getBoundingClientRect();
      const up = shown.top - top - RING_ROOM, down = shown.bottom - bottom + RING_ROOM;
      box.scrollTop += up < 0 ? up : Math.min(up, Math.max(0, down));
      return;
    }
  }
  region.addEventListener('focus', fitRegion);

  /** @param {number} room */
  function fit(room) {
    const scale = width && room ? Math.min(1, room / width) : 1;
    frame.style.transform = scale < 1 ? `scale(${scale})` : '';
  }

  const Observer = doc.defaultView?.ResizeObserver;
  const observer = Observer && new Observer(([entry]) => fit(entry.contentRect.width));
  observer?.observe(stage);

  /** @param {string} html the checked mail HTML, or '' when the email was refused
   * @param {{ width: number, label: string, dark: boolean, images: boolean }} view */
  function show(html, view) {
    const srcdoc = mailFrameDoc(html, { doc, dark: view.dark, images: view.images ? imageSources(doc) : '' });
    stage.hidden = !srcdoc;
    // No email, or a refused one: nothing to read, so no Tab stop. Focus already there stays until it moves on.
    region.tabIndex = srcdoc ? 0 : -1;
    width = view.width;
    stage.style.maxWidth = `${width}px`;
    frame.style.width = `${width}px`;
    // Size the frame to the new email in the same task that writes it, so a change in its height never jumps.
    if (srcdoc) setHeight(copy.measure(srcdoc, width, view.images) || parseFloat(frame.style.height));
    frame.title = view.label;
    // Writing the same srcdoc reloads the frame, so only a changed email, width or setting is written.
    if (!srcdoc) frame.removeAttribute('srcdoc');
    else if (frame.getAttribute('srcdoc') !== srcdoc) frame.setAttribute('srcdoc', srcdoc);
    const room = doc.defaultView?.getComputedStyle(stage).width;
    fit(room?.endsWith('px') ? parseFloat(room) : stage.clientWidth);
  }

  return { stage, frame, show, destroy: () => {
    clearTimeout(pending);
    for (const type of ['blur', 'focus']) win?.removeEventListener(type, ring);
    observer?.disconnect();
    copy.destroy();
  } };
}
