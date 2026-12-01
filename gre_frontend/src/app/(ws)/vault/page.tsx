import type { Metadata } from 'next';
import { WordList } from '@/components/study/WordList';

export const metadata: Metadata = { title: 'Learning progress' };

export default function Page() {
  return <WordList />;
}
