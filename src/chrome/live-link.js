// The header's Live page link. It opens the live page in a new tab, so the draft and its history stay where they
// were, and its description says so. Its focus ring is the 2px edge in --ui-ring-border that every BarkUI control
// draws, 2px off the words: UI SDK's own ring for a link is the pale --ui-ring halo alone. The width, colour and gap
// sit on the link and show only while UI SDK's :focus-visible rule gives the outline a style, so no stylesheet grows.

export const LIVE_HINT = 'Opens in a new tab';

/** @param {Document} doc */
export function mountLiveLink(doc) {
  const link = /** @type {HTMLAnchorElement | null} */ (doc.querySelector('.top a[href="/live"]'));
  if (!link) return;
  link.target = '_blank';
  link.rel = 'noopener';
  link.title = 'Open the live page in a new tab';
  link.setAttribute('aria-description', LIVE_HINT);
  Object.assign(link.style, { outlineWidth: '2px', outlineColor: 'var(--ui-ring-border)', outlineOffset: '2px' });
}
