import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Reset password',
  description: 'Your GRE vocabulary account.',
  path: '/reset-password',
  noindex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
