// One Agility page per id. No page: Next's 404. A page that breaks its shape fails the build or the request with
// its findings, never a half-drawn page. Plain createElement, so this file runs without a JSX step.
import { cache, createElement as h, Fragment } from 'react';
import { notFound } from 'next/navigation';
import { nextMetadata, nextPage, refusalMessage, staticParams } from '../../lib/agility.mjs';

export const dynamicParams = true;
export const revalidate = 60;

const load = cache((id) => nextPage(id));

export const generateStaticParams = () => staticParams();

export async function generateMetadata({ params }) {
  const { id } = await params;
  return nextMetadata(await load(id));
}

export default async function AgilityPage({ params }) {
  const { id } = await params;
  const page = await load(id);
  if (page.status === 404) notFound();
  if (page.status !== 200) throw new Error(refusalMessage(page));
  return h(Fragment, null,
    h('style', { dangerouslySetInnerHTML: { __html: page.css } }),
    h('div', { dangerouslySetInnerHTML: { __html: page.html } }));
}
