// A made-up photo, drawn in the browser: sky, clouds, hills, houses with windows and signs, a meadow and sensor
// grain, so it holds the soft areas, sharp edges, small words and fine texture a real photo does. No real place or
// person. The seed changes the scene. The four corners are red, green, blue and yellow, clockwise from the top left,
// so a test can tell whether a picture was turned or cropped.

/** Runs in the page. @param {{ width: number, height: number, seed: number, grain?: number, clear?: boolean }} opts */
export function drawPhoto({ width, height, seed, grain = 5, clear = false }) {
  let state = seed * 2654435761 >>> 0;
  const random = () => {
    state = state + 0x6d2b79f5 >>> 0;
    let t = Math.imul(state ^ state >>> 15, state | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const between = (a, b) => a + random() * (b - a);
  const sheet = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const canvas = sheet(width, height), ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  const noise = (cells, tint) => {
    const tile = sheet(cells, Math.max(2, Math.round(cells * height / width))), at = tile.getContext('2d');
    const data = at.createImageData(tile.width, tile.height);
    for (let i = 0; i < data.data.length; i += 4) {
      const v = random() < 0.5 ? 0 : 255;
      data.data.set(tint ? [tint[0], tint[1], tint[2], random() * 255] : [v, v, v, random() * 255], i);
    }
    at.putImageData(data, 0, 0);
    return tile;
  };
  // Noise at doubling scales, each fainter than the last, is what clouds, hills and ground look like.
  const texture = (from, to, strength, tint) => {
    for (let cells = from, a = strength; cells <= to; cells *= 2, a *= 0.72) {
      ctx.globalAlpha = a;
      ctx.drawImage(noise(cells, tint), 0, 0, width, height);
    }
    ctx.globalAlpha = 1;
  };
  const horizon = height * between(0.45, 0.6);
  if (!clear) {
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, `hsl(${between(200, 225)} 55% ${between(45, 62)}%)`);
    sky.addColorStop(1, `hsl(${between(20, 210)} 45% 84%)`);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);
    texture(3, 200, 0.45, [255, 255, 255]);
  }
  const hill = (base, rise, colour, strength) => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, height);
    const a = between(1, 3), b = between(5, 9), c = between(20, 40), p = random() * 6;
    for (let x = 0; x <= width; x += 4) {
      const t = x / width;
      ctx.lineTo(x, base - rise * (0.5 + 0.3 * Math.sin(a * t * 6 + p) + 0.15 * Math.sin(b * t * 6)
        + 0.03 * Math.sin(c * t * 6 + p)));
    }
    ctx.lineTo(width, height);
    ctx.clip();
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, width, height);
    texture(8, 1100, strength);
    ctx.restore();
  };
  hill(horizon, height * 0.28, `hsl(${between(200, 230)} 22% 58%)`, 0.12);
  hill(horizon + height * 0.05, height * 0.16, `hsl(${between(95, 160)} 24% 34%)`, 0.2);
  hill(horizon + height * 0.14, height * 0.06, `hsl(${between(70, 110)} 34% 40%)`, 0.22);
  const unit = Math.min(width, height) / 100;
  for (let i = 0, x = unit * 6; x < width - unit * 24; i++, x += unit * between(22, 36)) {
    const w = unit * between(13, 20), h = unit * between(12, 22), y = horizon + unit * between(12, 20) - h;
    ctx.fillStyle = `hsl(${between(0, 50)} ${between(25, 60)}% ${between(38, 78)}%)`;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = `rgb(0 0 0 / 0.1)`;
    for (let line = y; line < y + h; line += unit * 0.45) ctx.fillRect(x, line, w, unit * 0.08);
    ctx.fillStyle = `hsl(${between(0, 25)} 45% 28%)`;
    ctx.beginPath();
    ctx.moveTo(x - unit, y);
    ctx.lineTo(x + w / 2, y - unit * 6);
    ctx.lineTo(x + w + unit, y);
    ctx.fill();
    for (let row = 0; row < 2; row++) for (let col = 0; col < 3; col++) {
      const wx = x + w * (0.12 + col * 0.28), wy = y + h * (0.15 + row * 0.4);
      ctx.fillStyle = '#f4f1ea';
      ctx.fillRect(wx, wy, w * 0.2, h * 0.22);
      ctx.fillStyle = `hsl(215 35% ${between(12, 45)}%)`;
      ctx.fillRect(wx + unit * 0.25, wy + unit * 0.25, w * 0.2 - unit * 0.5, h * 0.22 - unit * 0.5);
    }
    ctx.fillStyle = '#20242c';
    ctx.font = `600 ${unit * 1.7}px sans-serif`;
    ctx.fillText(['Bakery', 'Books', 'Museum', 'Café', 'Harbour'][i % 5], x + unit, y + h - unit * 0.8);
  }
  for (let i = 0; i < 9000; i++) {
    const near = random() ** 1.6, x = random() * width, y = horizon + height * 0.2 + near * (height * 0.8 - horizon);
    const size = unit * (0.4 + near * 4);
    ctx.strokeStyle = `hsl(${between(65, 115)} ${between(25, 55)}% ${between(20, 60)}%)`;
    ctx.lineWidth = Math.max(1, size * 0.07);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + size * 0.1, y - size * 0.6, x + between(-0.5, 0.5) * size, y - size);
    ctx.stroke();
    if (i % 40) continue;
    ctx.fillStyle = `hsl(${between(0, 360)} 75% 62%)`;
    ctx.beginPath();
    ctx.arc(x, y - size, size * 0.22, 0, 7);
    ctx.fill();
  }
  if (grain) {
    for (let top = 0; top < height; top += 512) {
      const rows = Math.min(512, height - top), part = ctx.getImageData(0, top, width, rows), { data } = part;
      for (let i = 0; i < data.length; i += 4) {
        const v = (random() + random() + random() - 1.5) * 2 * grain;
        data[i] += v;
        data[i + 1] += v;
        data[i + 2] += v;
      }
      ctx.putImageData(part, 0, top);
    }
  }
  const corner = Math.round(Math.min(width, height) / 12);
  [['#e02020', 0, 0], ['#20a040', width - corner, 0], ['#2040e0', width - corner, height - corner],
    ['#f0d020', 0, height - corner]].forEach(([colour, x, y]) => {
    ctx.fillStyle = String(colour);
    ctx.fillRect(Number(x), Number(y), corner, corner);
  });
  return canvas;
}
