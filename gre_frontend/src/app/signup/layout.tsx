import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Sign up',
  description: 'Create a free account and start with the free study hand.',
  path: '/signup',
  noindex: false,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
