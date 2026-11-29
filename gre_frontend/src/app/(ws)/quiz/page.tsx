import type { Metadata } from 'next';
import { Suspense } from 'react';
import { QuizArena } from '@/components/study/QuizArena';

export const metadata: Metadata = { title: 'Alphabet Quiz' };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <QuizArena />
    </Suspense>
  );
}
