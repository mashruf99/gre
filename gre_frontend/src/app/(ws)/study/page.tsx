import type { Metadata } from 'next';
import { StudyDeck } from '@/components/study/StudyDeck';

export const metadata: Metadata = { title: 'Word Deck' };

export default function Page() {
  return <StudyDeck />;
}
