// Allow breaks after dots without adding characters to the path.
/** @param {Document} doc @param {string} path */
export function fieldPathText(doc, path) {
  const span = doc.createElement('span');
  span.style.overflowWrap = 'anywhere';
  const parts = path.split('.');
  span.append(parts[0]);
  for (const part of parts.slice(1)) {
    const breakPoint = doc.createElement('wbr');
    // Chrome otherwise inserts spaces here when it computes a control's accessible description.
    breakPoint.setAttribute('aria-hidden', 'true');
    span.append('.', breakPoint, part);
  }
  return span;
}
