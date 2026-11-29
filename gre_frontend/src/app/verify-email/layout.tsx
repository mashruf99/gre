import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Confirm your email',
  description: 'Your GRE vocabulary account.',
  path: '/verify-email',
  noindex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
