export const a = (el, html) => { el['innerHTML'] = html; };
export const b = (el, html) => Reflect.set(el, 'outerHTML', html);
