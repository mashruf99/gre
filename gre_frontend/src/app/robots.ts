import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo';

/** The signed-in workspace and the API hold nothing worth indexing. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/admin', '/study', '/quiz', '/vault', '/history'] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
