import { rgbHex } from '../../judge/browser/measure.mjs';
import { contrastRatio, hexColour } from '../../judge/lib/colour.mjs';

// Layers arrive nearest first. Keep fractional sRGB channels until each visible pixel is complete.
function composite(layers, label, ground = undefined) {
  const translucent = [];
  for (const colour of layers) {
    const hex = hexColour(rgbHex(colour));
    if (hex) {
      ground = hex.match(/../g).map(byte => parseInt(byte, 16));
      break;
    }
    const match = /^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*(0|0?\.\d+)\s*\)$/.exec(colour);
    if (!match || match.slice(1, 4).some(v => Number(v) > 255)) {
      throw Error('ungraded paint ' + colour + ': ' + label);
    }
    translucent.push(match.slice(1).map(Number));
  }
  if (!ground) throw Error('no solid ground: ' + label);
  for (const layer of translucent.reverse()) {
    const alpha = layer[3];
    ground = ground.map((v, i) => v + (layer[i] - v) * alpha);
  }
  return ground;
}

export function ratio(ink, bg, label) {
  // The surface under a border can differ from the one it must contrast with.
  const pixel = rgb => rgbHex('rgb(' + rgb.map(Math.round).join(', ') + ')');
  const ground = composite([bg].flat(), label);
  const foreground = composite([ink].flat(), label, ground);
  return contrastRatio(pixel(foreground), pixel(ground));
}

// Passed to paint as source. Read OKLab at full opacity so the canvas does not quantize faint ink.
export function paintColours(view, cornerPaint, remember = false) {
  const ctx = view.document.createElement('canvas').getContext('2d', { willReadFrequently: remember });
  const known = new Map(), grounds = new Map();
  const srgb = colour => {
    if (!colour?.startsWith('oklab(')) return colour;
    if (!remember) return read(colour);
    if (!known.has(colour)) known.set(colour, read(colour));
    return known.get(colour);
  };
  const read = colour => {
    const [opaque, alpha] = colour.slice(0, -1).split(/\s*\/\s*/);
    ctx.fillStyle = opaque + ')';
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return alpha === undefined || Number(alpha) === 1 ? 'rgb(' + [r, g, b].join(', ') + ')'
      : 'rgba(' + [r, g, b, alpha].join(', ') + ')';
  };
  const background = (el) => {
    if (!remember) return ground(el);
    if (!grounds.has(el)) grounds.set(el, ground(el));
    return grounds.get(el);
  };
  const ground = (el) => {
    const layers = [];
    let solid = false;
    for (let p = el; p; p = p.parentElement) {
      const style = view.getComputedStyle(p);
      // BarkUI paints the stepped corners with sixteen tiny patches outside the text.
      const corners = style.backgroundImage !== 'none' && cornerPaint(style);
      // Terminal has two 8px scroll shadows at the edges. Its text sits on the solid ground. Before them comes the
      // dot by the edited row, one character wide in the indent where no text stands, or nothing.
      const [mark, ...sizes] = style.backgroundSize.split(', ');
      const dot = style.backgroundImage.startsWith('radial-gradient(') && /^([\d.]+px) \1$/.test(mark)
        && parseFloat(mark) <= parseFloat(style.fontSize);
      const edges = p.matches('pre[data-slot=agility-tui-frame]')
        && (dot || style.backgroundImage.startsWith('none, '))
        && sizes.slice(0, 4).join(' ') === '24px 100% 24px 100% 8px 100% 8px 100%'
        && style.backgroundImage.match(/gradient\(/g)?.length === (dot ? 5 : 4);
      if (style.opacity !== '1' || (!solid && style.backgroundImage !== 'none' && !corners && !edges)) {
        throw new Error('Unknown paint: ' + p.localName + ' ' + p.dataset.slot + ' opacity ' + style.opacity
          + ' sizes ' + style.backgroundSize + ' repeat ' + style.backgroundRepeat);
      }
      if (solid || style.backgroundColor === 'rgba(0, 0, 0, 0)') continue;
      const colour = srgb(style.backgroundColor);
      layers.push(colour);
      solid = colour.startsWith('rgb(') || /^rgba\(.*,\s*1\)$/.test(colour);
    }
    if (!solid) throw Error('no solid ground for ' + el?.localName + ' ' + el?.dataset.slot);
    return layers;
  };
  // A border normally covers its own fill, even when contrast is measured against the outside.
  const border = (style, ink, fill, outside) => [srgb(ink),
    ...(style.backgroundClip.endsWith('border-box') ? fill : outside)];
  const shadow = (style, fill, outside) => {
    const first = style.boxShadow.split(/, (?=[a-z])/)[0];
    const ink = first.match(/^(?:rgba?|oklab)\([^)]+\)/)?.[0];
    if (!ink) throw Error('ungraded shadow ' + first);
    return [srgb(ink), ...(first.includes('inset') ? fill : outside)];
  };
  return { background, border, shadow, srgb };
}
