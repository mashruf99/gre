'use client';

import Link from 'next/link';
import { useState } from 'react';
import { X } from 'lucide-react';
import { useWs } from './Workspace';

/** First-run guide for free accounts: what is free, how mastery works, how to get a pass. */
export function WelcomeCard() {
  const ws = useWs();
  const key = `gre_welcome_done_${ws.user.id}`;
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  });
  if (ws.isPaid || hidden) return null;

  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(key, '1');
    } catch {
      // Private mode: it shows again next visit, which is harmless.
    }
  };
  const { openCards, trialSize, trialSeconds, bonusScore } = ws.rules;

  return (
    <section className="welcome-card" aria-labelledby="welcome-title">
      <button type="button" className="btn btn-ghost btn-icon absolute top-2 right-2" aria-label="Close the welcome guide" onClick={dismiss}>
        <X size={18} />
      </button>
      <h2 id="welcome-title" className="font-display text-lg font-bold">
        Welcome! Here&apos;s how it works
      </h2>
      <ol className="welcome-steps">
        <li>
          <b>Study your {openCards} free cards.</b> Tap <i>I know it</i> and pick the right meaning, or <i>I don&apos;t know</i> to read its
          meaning first.
        </li>
        <li>
          <b>Take the free test.</b> {trialSize} words in {Math.round(trialSeconds / 60)} minutes. Score {bonusScore} or more and your first
          package gets an extra month free. A right answer in a quiz makes a word <i>Mastered</i>.
        </li>
        <li>
          <b>Unlock all {ws.totalWords} words</b> with a 1, 2 or 3-month pass, paid with bKash, Nagad, Rocket or Upay.
        </li>
      </ol>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={dismiss}>
          Start studying
        </button>
        <Link href="/quiz?trial=1" className="btn btn-outline">
          Take the free test
        </Link>
      </div>
    </section>
  );
}
