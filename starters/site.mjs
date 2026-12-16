// The site both starters serve (M4, docs/SITE.md): pages at paths, the header and footer every page shows, and
// redirects. Edit it for your site. A page with no `sections` is read from Barkpark by its id with PAGE_QUERY, so
// `home` and `about` here are page documents in AGILITY_DATASET; a draft page shows only in a drafts preview.

/** A section of blocks, one row each across a 12-column frame. @param {string} id @param {object[]} blocks */
function rows(id, blocks) {
  const places = Object.fromEntries(blocks.map((block, i) => [block.id, { area: [i + 1, 1, i + 2, 13] }]));
  return { type: 'section', id, blocks, layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 12, ref: true, places } }, relations: [] } };
}

export default {
  type: 'site', id: 'starter-site', baseUrl: 'https://site.example',
  globalSections: {
    header: rows('site-header', [{ type: 'paragraph', id: 'site-name', text: 'Example site' },
      { type: 'link', id: 'site-about', text: 'About', href: '/about' }]),
    footer: rows('site-footer', [{ type: 'paragraph', id: 'site-note', text: 'Each page ships with its proof.' }]),
  },
  pages: [
    { id: 'home', path: '/', title: 'Home' },
    { id: 'about', path: '/about', title: 'About', lastmod: '2026-12-01' },
    { id: 'launch', path: '/launch', title: 'Launch', draft: true,
      sections: [rows('launch', [{ type: 'heading', id: 'launch-title', level: 1, heading: 'Launching soon' }])] },
  ],
  redirects: [
    { from: '/home', to: '/', status: 301 },
    { from: '/about-us', to: '/about', status: 308 },
  ],
};
