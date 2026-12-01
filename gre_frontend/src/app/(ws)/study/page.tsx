import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StudyDeck } from '@/components/study/StudyDeck';

export const metadata: Metadata = { title: 'Word Deck' };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <StudyDeck />
    </Suspense>
  );
}
