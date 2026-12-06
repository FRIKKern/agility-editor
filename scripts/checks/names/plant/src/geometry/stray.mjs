// A planted defect: widthOf is read but nothing declares or imports it, and document is a browser global read
// outside the DOM layers. The rest is declared: hoisting, destructuring, shadowing, labels and typeof.
export const span = (area) => widthOf(area) + gap(area);
function gap({ a = 0, b: [c, ...d] }) {
  outer: for (const x of d) { for (const y of d) if (x === y) continue outer; }
  const document = typeof missing === 'undefined' ? c : 0;
  return a + document;
}
export const page = () => document.title;
