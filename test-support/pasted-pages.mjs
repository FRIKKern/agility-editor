// Several paragraphs as Word, a web page and an email put them on the clipboard. All of it is made up.
const word = (/** @type {string} */ words) => `<p class=MsoNormal style='margin:0cm;line-height:115%'><span lang=EN-GB `
  + `style='font-size:12.0pt;font-family:"Times New Roman",serif'>${words}<o:p></o:p></span></p>`;

export const PAGES = {
  Word: {
    html: '<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{margin:0cm}</style></head>'
      + `<body lang=EN-GB><!--StartFragment-->${word('The boat leaves at <i>nine</i>.')}`
      + `${word('Read <a href="https://example.org/tides">the tide table</a> first.')}${word('Bring a coat.')}`
      + '<!--EndFragment--></body></html>',
    text: 'The boat leaves at nine.\r\nRead the tide table first.\r\nBring a coat.\r\n',
    words: ['The boat leaves at nine.', 'Read the tide table first.', 'Bring a coat.'],
  },
  'a web page': {
    html: '<meta charset="utf-8"><div style="font-family:Arial;color:rgb(32,33,36)"><h2>On the pier</h2>'
      + '<p style="margin:0 0 16px">Tickets are sold <em>on board</em>, and <strong>only there</strong>.</p>'
      + '<p>See <a href="https://example.org/map" target="_blank">the map</a> before you come.</p></div>',
    text: 'On the pier\n\nTickets are sold on board, and only there.\n\nSee the map before you come.',
    words: ['On the pier', 'Tickets are sold on board, and only there.', 'See the map before you come.'],
  },
  'an email': {
    html: '<div dir="ltr"><div>Hi,</div><div><br></div><div>The kiosk opens in <i>May</i>.</div><div><br></div>'
      + '<div>Write to <a href="mailto:pier@example.org">the pier</a>.</div><div><br></div><div>Best,</div></div>',
    text: 'Hi,\n\nThe kiosk opens in May.\n\nWrite to the pier.\n\nBest,',
    words: ['Hi,', 'The kiosk opens in May.', 'Write to the pier.', 'Best,'],
  },
};
