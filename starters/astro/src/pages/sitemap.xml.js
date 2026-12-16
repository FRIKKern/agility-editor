// /sitemap.xml: every published page the site lets search engines index, from the site itself (docs/SITE.md). A
// site that breaks its type fails the build or the request with its findings.
import { astroAnswer, astroResponse } from '../lib/agility.mjs';

export async function GET() {
  const answer = await astroAnswer('/sitemap.xml');
  if (answer.kind === 'refused') throw new Error(answer.body);
  return astroResponse(answer);
}
