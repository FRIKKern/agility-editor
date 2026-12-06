// Not a defect: the canvas layer may read the page's globals.
export const paint = () => requestAnimationFrame(() => document.body.append(document.createElement('div')));
