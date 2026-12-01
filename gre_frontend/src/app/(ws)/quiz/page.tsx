import type { Metadata } from 'next';
import { Suspense } from 'react';
import { QuizArena } from '@/components/study/QuizArena';

export const metadata: Metadata = { title: 'Quiz' };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <QuizArena />
    </Suspense>
  );
}
