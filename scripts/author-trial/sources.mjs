// The author's own material, all made up: text as Word, a web page and a plain text file put it on the clipboard, and
// two pictures as files (one the size a phone camera makes).
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const word = (style, words) => `<p class=${style} style='margin:0cm;line-height:115%'><span lang=EN-GB `
  + `style='font-size:12.0pt;font-family:"Times New Roman",serif;color:#1F3864'>${words}<o:p></o:p></span></p>`;
const bullet = (words) => `<p class=MsoListParagraphCxSpMiddle style='text-indent:-18.0pt;`
  + `mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol;mso-list:Ignore'>·`
  + `<span style='font:7.0pt "Times New Roman"'>`
  + `&nbsp;&nbsp;&nbsp;&nbsp; </span></span><![endif]><span lang=EN-GB>${words}<o:p></o:p></span></p>`;

export const PLAIN = 'The market opens at nine every Saturday, rain or shine.\n\n'
  + 'Bring a bag and some change. Most stalls take cards, but the honey seller does not.\n\n'
  + 'Dogs are welcome on a lead.';

/** What each source puts on the clipboard: `html` (or none) and `text`. */
export const CLIPS = {
  word: {
    html: `<html xmlns:o="urn:schemas-microsoft-com:office:office" `
      + `xmlns:w="urn:schemas-microsoft-com:office:word">`
      + `<head><meta name=Generator content="Microsoft Word 15"><style>p.MsoNormal{margin:0cm;font-size:12pt}</style>`
      + `</head><body lang=EN-GB><!--StartFragment-->`
      + `<h2 style='color:#2F5496'>What to buy in June<o:p></o:p></h2>`
      + word('MsoNormal', 'The <b>first strawberries</b> arrive in the <i>second week</i> of June, and they sell out '
        + 'before eleven. Ask <a href="https://market.example/growers">the growers</a> which ones keep.')
      + word('MsoNormal', 'New potatoes come straight from the field “with the soil on” – that’s how you know.')
      + bullet('Strawberries') + bullet('New potatoes') + bullet('Goat’s cheese')
      + `<!--EndFragment--></body></html>`,
    text: 'What to buy in June\r\nThe first strawberries arrive in the second week of June, and they sell out before '
      + 'eleven. Ask the growers which ones keep.\r\nNew potatoes come straight from the field “with the soil on” – '
      + 'that’s how you know.\r\n·\tStrawberries\r\n·\tNew potatoes\r\n·\tGoat’s cheese\r\n',
  },
  web: {
    html: '<meta charset="utf-8"><div style="font-family:Arial;color:rgb(32,33,36);background:#fff">'
      + '<p style="margin:0 0 16px">Thirty growers sell at the market, and <strong>none of them travels more than 40 '
      + 'kilometres</strong>.</p><blockquote>We pick at five and sell at nine.</blockquote>'
      + '<p>Read <a href="https://market.example/map" target="_blank">the map of stalls</a> before you come.</p></div>',
    text: 'Thirty growers sell at the market, and none of them travels more than 40 kilometres.\n\nWe pick at five and '
      + 'sell at nine.\n\nRead the map of stalls before you come.',
  },
  plain: { html: '', text: PLAIN },
  line: { html: '', text: 'Come early for the bread.' },
};

/** Draws a picture in a tab and saves it as a file, as if it came from a camera or a folder. */
async function draw(tab, path, w, h, type, noise) {
  const data = await tab.evaluate(`(() => { const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h};
    const g = c.getContext('2d'), W = ${w}, H = ${h}; g.fillStyle = '#9cc7e0'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#7d9b6a'; g.fillRect(0, H * .7, W, H * .3);
    for (let i = 0; i < 4; i++) { const x = W * (.04 + i * .24);
      g.fillStyle = ['#c0392b', '#e0a030', '#2e7d5b', '#3b5b8c'][i];
      g.beginPath(); g.moveTo(x, H * .4); g.lineTo(x + W * .1, H * .25); g.lineTo(x + W * .2, H * .4); g.fill();
      g.fillStyle = '#6b4a2f'; g.fillRect(x, H * .6, W * .2, H * .15);
      for (let k = 0; k < 9; k++) { g.fillStyle = ['#d33', '#e83', '#5a3'][k % 3]; g.beginPath();
        g.arc(x + W * (.02 + k * .02), H * .59, W * .012, 0, 7); g.fill(); } }
    if (${noise}) { const d = g.getImageData(0, 0, W, H); for (let i = 0; i < d.data.length; i += 4) {
      const n = Math.random() * 28 - 14; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; }
      g.putImageData(d, 0, 0); }
    return c.toDataURL('${type}', .92); })()`);
  const bytes = Buffer.from(data.split(',')[1], 'base64');
  await writeFile(path, bytes);
  return bytes.length;
}

export async function makePictures(tab, dir) {
  const files = { photo: join(dir, 'IMG_4211.jpg'), small: join(dir, 'market-stalls.png'),
    web: join(dir, 'stalls-for-web.jpg'), web2: join(dir, 'berries-for-web.jpg') };
  const photo = await draw(tab, files.photo, 4032, 3024, 'image/jpeg', true);
  const small = await draw(tab, files.small, 1200, 800, 'image/png', false);
  const web = await draw(tab, files.web, 1600, 1067, 'image/jpeg', true);
  const web2 = await draw(tab, files.web2, 1600, 1067, 'image/jpeg', true);
  return { files, said: `bytes: phone photo ${photo}, drawing ${small}, two photos made for the web ${web} ${web2}` };
}
