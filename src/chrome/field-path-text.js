// Hide break opportunities from the accessibility tree so a field description speaks one path.
/** @param {Document} doc @param {string} path */
export function fieldPathText(doc, path) {
  const span = doc.createElement('span');
  span.style.overflowWrap = 'anywhere';
  const parts = path.split('.');
  span.append(parts[0]);
  for (const part of parts.slice(1)) {
    const breakPoint = doc.createElement('wbr');
    breakPoint.setAttribute('aria-hidden', 'true');
    span.append('.', breakPoint, part);
  }
  return span;
}
