import type { Metadata } from 'next';
import { BRAND_NAME } from '@/lib/brand';

/** Public origin, for canonical URLs and the sitemap. Set NEXT_PUBLIC_SITE_URL when deploying. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/+$/, '');

export const SITE_TITLE = 'GRE Vocabulary Flashcards & Quizzes with Bangla Meanings';

export const SITE_DESCRIPTION =
  'Master GRE vocabulary with flashcards, honesty checks and five timed quiz formats — every word with its Bangla meaning, synonyms, antonyms and an example sentence.';

export const SITE_KEYWORDS = [
  'GRE vocabulary',
  'GRE words',
  'GRE flashcards',
  'GRE word list Bangla',
  'GRE preparation Bangladesh',
  'vocabulary quiz',
];

type PageSeo = {
  title: string;
  description: string;
  path: string;
  /** Keep a page out of the index (sign-in and account screens). */
  noindex?: boolean;
};

/** Metadata for one page; the root layout supplies the title template. */
export function pageMetadata({ title, description, path, noindex }: PageSeo): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title: `${title} · ${BRAND_NAME}`, description, url: path },
    ...(noindex ? { robots: { index: false, follow: false } } : {}),
  };
}
