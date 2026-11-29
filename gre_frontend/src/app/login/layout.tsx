import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Log in',
  description: 'Your GRE vocabulary account.',
  path: '/login',
  noindex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
