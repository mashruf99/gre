import Link from 'next/link';
import { AmbientCanvas } from '@/components/study/AmbientCanvas';
import { PublicHeader } from '@/components/kit/PublicFrame';
import { LandingCta } from '@/components/kit/LandingCta';
import { BRAND_TAGLINE } from '@/lib/brand';

const FEATURES = [
  {
    suit: '♠',
    title: 'Word Deck',
    body: 'Flip a card, say whether you know it, then prove it with a four-option honesty check. Misses go to your practice pile.',
  },
  {
    suit: '♥',
    title: 'Timed quizzes, five formats',
    body: 'Definition match, fill in the blank, closest synonym, antonym and Bangla to English — or mix them all against the clock.',
  },
  {
    suit: '♦',
    title: 'Bangla meanings',
    body: 'Every word with its Bangla meaning, English definition, synonyms, antonyms, an example sentence and pronunciation.',
  },
  {
    suit: '♣',
    title: 'A plan to your exam date',
    body: 'Set your GRE date and get a daily card target, a streak and a 14-day activity map that keep you on pace.',
  },
];

export default function Home() {
  return (
    <>
      <AmbientCanvas />
      <div className="public-page">
        <PublicHeader right={<LandingCta size="sm" />} />

        <main className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-12 px-4 py-12 lg:grid-cols-[1.1fr_1fr] lg:py-20">
          <section>
            <p className="font-mono text-xs font-bold text-accent-bright">{BRAND_TAGLINE.toUpperCase()}</p>
            <h1 className="mt-4 font-display text-4xl font-bold leading-tight sm:text-5xl">Learn every GRE word, one card at a time.</h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground">
              Flashcards with honesty checks, five timed quiz formats and Bangla meanings for every word. Start with a free hand of cards and a
              timed assessment — score well and your first pass comes with an extra month.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <LandingCta />
              <Link href="#how" className="btn btn-ghost btn-lg">
                How it works
              </Link>
            </div>
          </section>

          <section aria-label="A sample card" className="mx-auto w-full max-w-md">
            <div className="playing-face shadow-2xl" style={{ minHeight: 360, transform: 'rotate(-2deg)' }}>
              <div className="flex items-start justify-between">
                <span className="card-number">
                  01<small>♠</small>
                </span>
                <span className="rounded border bg-elevated px-2 py-1 font-mono text-xs uppercase">verb</span>
              </div>
              <div className="word-center">
                <p className="card-word">ABATE</p>
                <p className="font-bangla text-2xl font-bold text-accent-bright">হ্রাস পাওয়া; কমে যাওয়া</p>
                <p className="word-prompt">to become less intense or widespread</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <span className="btn btn-primary known-button h-12">Known</span>
                <span className="btn btn-outline h-12">Unknown</span>
              </div>
            </div>
          </section>
        </main>

        <section id="how" className="mx-auto grid w-full max-w-6xl gap-4 px-4 pb-20 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <div key={f.title} className="metric-item">
              <span className="font-display text-3xl text-accent-bright" aria-hidden>
                {f.suit}
              </span>
              <h2 className="mt-3 font-semibold">{f.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
            </div>
          ))}
        </section>

        <footer className="border-t px-4 py-6 text-center text-xs text-muted-foreground">
          <Link href="/privacy" className="hover:underline">
            Privacy
          </Link>
        </footer>
      </div>
    </>
  );
}
