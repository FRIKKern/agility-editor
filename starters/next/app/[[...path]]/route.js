// Every path on the site, `/` and /sitemap.xml too: a page between the site's header and footer, the sitemap, a
// redirect with its own status, or a 404. A page or site that breaks its type fails the build or the request with
// its findings, never a half-drawn page. A route handler, so each answer keeps its status and headers.
import { nextResponse, staticParams } from '../../lib/agility.mjs';

export const dynamicParams = true;
export const revalidate = 60;

export const generateStaticParams = () => staticParams();

export const GET = (request) => nextResponse(new URL(request.url).pathname);
