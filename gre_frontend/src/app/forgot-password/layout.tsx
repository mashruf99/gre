import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Forgot password',
  description: 'Your GRE vocabulary account.',
  path: '/forgot-password',
  noindex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
