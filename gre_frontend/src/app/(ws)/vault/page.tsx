import type { Metadata } from 'next';
import { WordList } from '@/components/study/WordList';

export const metadata: Metadata = { title: 'Word Database' };

export default function Page() {
  return <WordList />;
}
