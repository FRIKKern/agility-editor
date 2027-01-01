/** The link sign, as by Action in "+ Block" (../chrome/block-drawings.js). The canvas can't import that layer, so
 * test/format-line.test.mjs holds the two alike. @param {Document} doc */
export function linkSign(doc) {
  const ns = 'http://www.w3.org/2000/svg', svg = doc.createElementNS(ns, 'svg'), path = doc.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', 'M6.75 5.25H4.75A2.75 2.75 0 0 0 4.75 10.75H6.75M9.25 5.25H11.25'
    + 'A2.75 2.75 0 0 1 11.25 10.75H9.25M5.5 8H10.5');
  path.setAttribute('transform', 'rotate(-45 8 8)');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.5');
  svg.append(path);
  return svg;
}
