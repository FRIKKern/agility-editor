// Read both schemes from the built document alone. Resolve the shipped neutral light-dark() subset and the
// inline card fills against the body ink. No editor CSS, full cascade, forced colours or browser paint.
import { deepEqual, equal, match, ok, throws } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { contrastRatio } from '../../judge/lib/colour.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { DOMParser } = new JSDOM('').window;
const pair = /(--ui-[\w-]+):\s*light-dark\((#[\da-f]{6}),\s*(#[\da-f]{6})\);/g;
const fill = /background:\s*light-dark\(var\((--ui-[\w-]+)\),\s*var\((--ui-[\w-]+)\)\);/;

export function cardContrast(html, where) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const css = [...doc.querySelectorAll('head style')].map(el => el.textContent).join('\n')
    .replace(/\/\*[^]*?\*\//g, '');
  const root = css.match(/:root\s*\{([^}]*)\}/)?.[1] ?? '';
  const tokens = new Map([...root.matchAll(pair)].map(([, key, light, dark]) => [key, [light, dark]]));
  const inline = [...doc.querySelectorAll('[style]')].map(el => el.getAttribute('style')).join('\n');
  const lengths = new Set([...root.matchAll(/(--ui-[\w-]+):\s*[\d.]+rem;/g)].map(m => m[1]));
  const refs = [...new Set([...(css + inline).matchAll(/var\(\s*(--ui-[\w-]+)/g)].map(m => m[1]))];
  const sans = /--ui-font-sans:\s*system-ui,\s*sans-serif;/.test(root);
  const missing = refs.filter(key => key === '--ui-font-sans' ? !sans : !tokens.has(key) && !lengths.has(key));
  ok(!missing.length, where + ' missing ' + missing.join(', '));
  match(root, /color-scheme:\s*light dark;/, where + ' color-scheme');
  const body = css.match(/\bbody\s*\{([^}]*)\}/)?.[1] ?? '';
  const ink = body.match(/\bcolor:\s*var\((--ui-[\w-]+)\);/)?.[1];
  equal(ink, '--ui-foreground', where + ' inherited ink');
  match(body, /background:\s*var\(--ui-background\);/, where);
  const minimum = [Infinity, Infinity];
  for (const [part, title, words] of [['main', 'Note', 'Doors open at noon.'], ['footer', '42', 'Seats left']]) {
    const card = doc.querySelector(`${part} div[data-block="p1"]`);
    ok(card, where + ' missing ' + part + ' card');
    deepEqual([...card.querySelectorAll('p')].map(p => p.textContent), [title, words]);
    const style = card.getAttribute('style') ?? '';
    const bg = style.match(fill);
    ok(bg, where + ' card fill');
    equal(style.match(/background(?:-color)?:/g)?.length, 1, where + ' card fill overridden');
    deepEqual(bg.slice(1), ['--ui-muted', '--ui-muted-hover'], where + ' card fill tokens');
    for (const el of [card, ...card.querySelectorAll('[style]')]) {
      const color = el.getAttribute('style').match(/(?:^|;)\s*color:\s*([^;]+)/)?.[1];
      ok(!color || color === 'inherit', where + ' ink override');
    }
    for (const [i, scheme] of ['light', 'dark'].entries()) {
      // Static card fill is decorative and exempt from the 3:1 control boundary rule. Test text on its fill.
      const tint = tokens.get(bg[i + 1])[i];
      const ratio = contrastRatio(tokens.get(ink)[i], tint);
      ok(ratio >= 7, `${where} ${part} ${scheme} contrast ${ratio}:1`);
      minimum[i] = Math.min(minimum[i], ratio);
    }
  }
  return minimum;
}

// Plant faults in each framework's emitted bytes. A replacement that stops matching must fail too.
export function checkStarterCards(html, where) {
  const ratios = cardContrast(html, where);
  const plant = (from, to, failure) => throws(() => cardContrast(html.replace(from, to), where), failure);
  plant(/--ui-font-sans:[^;]+;/, '', /missing --ui-font-sans/);
  plant(/--ui-font-sans:[^;]+;/, '--ui-font-sans: 0rem;', /missing --ui-font-sans/);
  plant(/--ui-muted-hover:[^;]+;/, '', /missing --ui-muted-hover/);
  // Each altered channel gives just under 7:1 on its card. Rounding before the comparison must fail.
  plant(/--ui-foreground:[^;]+;/, '--ui-foreground: light-dark(#535353, #ffffff);', /light contrast/);
  plant(/--ui-foreground:[^;]+;/, '--ui-foreground: light-dark(#000000, #a5a5a5);', /dark contrast/);
  plant('color-scheme: light dark;', 'color-scheme: light;', /color-scheme/);
  plant(/background: light-dark\(var\(--ui-muted\)[^;]+;/g, 'background: transparent;', /card fill/);
  const [light, dark] = ratios.map(n => n.toFixed(2));
  console.log(`${where} card contrast in light ${light}:1 and dark ${dark}:1`);
}
