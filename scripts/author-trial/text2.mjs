// A long article an ordinary author might write, all made up: about 1,500 words, a third of it pasted from a Word file,
// a web page and an email.
import { MAIL_MORE, MORE, WEB_MORE, WORD_MORE } from './more2.mjs';
import { CLIPS } from './sources.mjs';

export const TITLE = 'The old bath house opens again';
export const LEAD = 'After eleven years behind a fence, the bath house by the harbour lets people in on the first '
  + 'Saturday in May. We have followed the work since the first window was taken out.';
export const OPENING = [
  'It began with a leak. A plumber went down to the cellar to change a valve, and came up again to say that the whole '
    + 'floor was moving. The town closed the doors the same afternoon, and most of us thought that was the end of it.',
  'What saved the house was a list. Somebody at the library asked people to write down what they remembered, and in '
    + 'three weeks there were four hundred names on it. Nearly all of them had learned to swim in the same cold pool.',
  'This is the story of how it was done, what it cost, and what you need to know before you come.',
];
export const SECTIONS = [
  { heading: 'A house nobody wanted', words: [
    'For the first years the house stood empty. Pigeons moved into the boiler room, and the clock over the entrance '
      + 'stopped at ten past four. The town asked for offers twice and got none that kept the pool.',
    'The turning point was small. A class of ten-year-olds measured the pool with string, and wrote to the council '
      + 'that it was still exactly twenty-five metres long. The letter was read aloud at a meeting that was meant to be '
      + 'about parking.'] },
  { heading: 'What the builders found', words: [
    'Behind the white tiles there were older tiles, green ones with a pattern of reeds. They had been covered in the '
      + 'fifties, when green was out of fashion. Two thirds could be saved, and the rest were made again by hand.',
    'They also found a door that is not on any drawing. It leads to a room of three square metres with a bench and a '
      + 'hook. Nobody knows what it was for, and the builders have left it as it was.'],
    list: ['Four thousand green tiles', 'One stopped clock', 'A door on no drawing'] },
  { heading: 'Warm water from the harbour', words: [
    'The old boiler burned oil, and on cold days you could smell it from the ferry. The new one takes its heat from the '
      + 'sea. Water from the harbour runs through a pipe under the street, gives off a few degrees, and runs back.',
    'It sounds like a trick, but the sums are simple. The house uses a third of the power it used before, and the pool '
      + 'is two degrees warmer.'], quote: 'My grandmother swam here in a wool suit. I am going to try it in May.' },
];
export const LAST = [
  { heading: 'Before you come', words: ['You can walk in without a ticket for the first two weeks. After that you '
    + 'book a time, because there is room for sixty people in the water and no more.'],
    list: ['Bring a towel and a padlock', 'Shower before you swim', 'Children under eight swim with an adult'] },
  { heading: 'Getting there', words: ['The tram stops outside. There are twelve places for cars, and they are kept for '
    + 'people who cannot walk far. There is room for two hundred bicycles behind the house, under a roof.'],
    list: ['Tram 4 to Harbour Square', 'Bus 31 to the ferry', 'On foot along the quay'] },
  { heading: 'Thank you', words: ['Many people gave an evening or a year to this house. Their names are on the wall '
    + 'beside the clock, which is going again. It is still four minutes slow, and we have decided to keep it that way.'],
    quote: 'It was never about the pool. It was about having somewhere to meet when it rains.' },
];

[...SECTIONS, ...LAST].forEach((part, i) => part.words.push(...MORE[i]));

const word = (words) => `<p class=MsoNormal style='margin:0cm;line-height:115%'><span lang=EN-GB `
  + `style='font-size:12.0pt;font-family:"Calibri",sans-serif;color:black'>${words}<o:p></o:p></span></p>`;
const strip = (html) => html.replace(/<[^>]+>/g, '');
const wordRows = [
  'The money came from three places. The town paid <b>forty per cent</b>, a fund for old buildings paid a third, and '
    + 'the rest was raised by people who sold cakes, ran races and <i>gave up their summer holidays</i>.',
  'The largest single gift came from a woman who asked not to be named. She had been a cashier at the bath house for '
    + 'nineteen years, and wrote that she would like to see somebody else do the counting for once.',
  'There were nights when it did not add up. In the second winter the price of steel went up by half, and the roof had '
    + 'to wait. The builders put up a tent instead, and worked under it from November to March.',
  'In the end the house cost six per cent more than planned. The accounts are open to all at '
    + '<a href="https://bathhouse.example/accounts">the page with every invoice</a>.', ...WORD_MORE];
CLIPS.wordlong = {
  html: `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta name=Generator `
    + `content="Microsoft Word 15"></head><body lang=EN-GB><!--StartFragment-->`
    + `<h2 style='color:#2F5496'>What it cost<o:p></o:p></h2>${wordRows.map(word).join('')}<!--EndFragment--></body></html>`,
  text: ['What it cost', ...wordRows.map(strip)].join('\r\n'),
};
const webRows = [
  'The bath house was drawn in 1911 by an architect who had never learned to swim. She said so herself, in a talk to '
    + 'the workers’ club, and added that it had made her careful about the steps.',
  'The hall is <strong>nine metres high</strong>. In the morning the light comes in from the east and falls on the '
    + 'water, and in the evening it falls on the gallery, where people used to sit and knit.',
  'Read more about <a href="https://museum.example/bath" target="_blank">the drawings from 1911</a>.', ...WEB_MORE];
CLIPS.weblong = {
  html: `<meta charset="utf-8"><div class="body" style="font-family:Georgia;background:#fff"><h3>The architect</h3>`
    + `${webRows.map((row) => `<p style="margin:0 0 16px">${row}</p>`).join('')}<ul><li>Drawn in 1911</li>`
    + `<li>Opened in 1913</li><li>Closed in 2015</li></ul></div>`,
  text: ['The architect', ...webRows.map(strip), '• Drawn in 1911\n• Opened in 1913\n• Closed in 2015'].join('\n\n'),
};
const mailRows = ['Hi,', 'here is what I can say about the opening hours. We open at half past six on weekdays, so that '
  + 'people can swim before work, and at nine in the weekend. The last hour each evening is for grown-ups only.',
'The sauna is hot from ten. It holds twelve people, and it is mixed on all days except Tuesday.', MAIL_MORE, 'Best,<br>The desk'];
CLIPS.mail = {
  html: `<meta charset='utf-8'><div dir="ltr">${mailRows.map((row) => `<div>${row}</div><div><br></div>`).join('')}</div>`,
  text: mailRows.map((row) => strip(row.replace('<br>', '\n'))).join('\n\n'),
};
