'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Star } from 'lucide-react';
import type { Word } from '@/lib/words';
import { WordCardDialog } from './WordCardDialog';
import { useWs } from './Workspace';

const PAGE = 50;

type Section = 'all' | 'weak' | 'favorite' | 'learned' | 'unseen';
const SECTIONS: [Section, string][] = [
  ['all', 'All words'],
  ['weak', 'Wrong answers'],
  ['favorite', '★ Favourites'],
  ['learned', 'Mastered'],
  ['unseen', 'Unseen'],
];
/** Where "Quiz this section" points; favourites have no quiz pool yet. */
const QUIZ_POOL: Partial<Record<Section, string>> = { all: 'all', weak: 'weak', learned: 'learned', unseen: 'unlearned' };

/** Learning progress: every word, its status, and a card to attempt it. */
export function WordList() {
  const ws = useWs();
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<Section>('all');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<Word | null>(null);

  const base = ws.isPaid ? ws.words : ws.freeWords.slice(0, ws.rules.openCards);
  const locked = Math.max(0, ws.totalWords - base.length);

  /**
   * A word's meaning shows only once the student has answered it correctly
   * (the deck's check, a quiz, or the card opened from this list). Until
   * then the English word stands alone, so the list is not an answer sheet.
   */
  const revealed = (word: string) => !!ws.mastered[word] || ws.history[word]?.status === 'learned';

  const inSection = (w: Word) => {
    const h = ws.history[w.word];
    const m = !!ws.mastered[w.word];
    switch (section) {
      case 'weak':
        return h?.status === 'weak' && !m;
      case 'favorite':
        return !!ws.favorites[w.word];
      case 'learned':
        return m;
      case 'unseen':
        return !h && !m;
      default:
        return true;
    }
  };

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return base.filter(
      (w) =>
        inSection(w) &&
        // A hidden meaning is not searchable either, or the search would give it away.
        (!q || (revealed(w.word) ? `${w.word} ${w.meaningEn ?? ''} ${w.meaningBn ?? ''}` : w.word).toLowerCase().includes(q))
    );
    // inSection() and revealed() read only the values listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, section, query, ws.history, ws.mastered, ws.favorites]);

  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const safe = Math.min(page, pages - 1);
  const rows = list.slice(safe * PAGE, safe * PAGE + PAGE);
  const counts = useMemo(() => {
    const words = new Set(base.map((w) => w.word));
    const inBase = (w: string) => words.has(w);
    return {
      weak: Object.entries(ws.history).filter(([w, h]) => inBase(w) && h.status === 'weak' && !ws.mastered[w]).length,
      favorite: Object.keys(ws.favorites).filter(inBase).length,
      learned: Object.keys(ws.mastered).filter(inBase).length,
      unseen: base.filter((w) => !ws.history[w.word] && !ws.mastered[w.word]).length,
    } as Partial<Record<Section, number>>;
  }, [base, ws.history, ws.mastered, ws.favorites]);

  const empty: Record<Section, string> = {
    all: 'No words in this list yet.',
    weak: 'No wrong answers. Words you answer wrongly land here so you can try them again.',
    favorite: 'No favourites yet. Tap the ☆ next to a word to keep it here.',
    learned: 'Nothing mastered yet. A right answer in a quiz makes a word Mastered.',
    unseen: 'You have seen every word. Well done!',
  };

  return (
    <div>
      {open && <WordCardDialog word={open} onClose={() => setOpen(null)} />}
      <div className="study-title">
        <div>
          <h1>
            Learning progress <span className="text-accent-bright">♦</span>
          </h1>
          <p>Tap a word to test yourself. Its meaning appears here once you answer it correctly.</p>
        </div>
        <span className="font-mono text-xs text-muted-foreground">{list.length} words</span>
      </div>

      <input
        className="field"
        aria-label="Search words or meanings"
        placeholder="Search a word (or the meaning of one you have answered)…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setPage(0);
        }}
      />
      <div className="my-4 flex flex-wrap gap-2" role="group" aria-label="Sections">
        {SECTIONS.map(([v, l]) => (
          <button
            key={v}
            type="button"
            aria-pressed={section === v}
            className={`btn btn-outline btn-sm ${section === v ? 'is-on' : ''}`}
            onClick={() => {
              setSection(v);
              setPage(0);
            }}
          >
            {l}
            {counts[v] !== undefined && <span className="font-mono text-xs opacity-75">{counts[v]}</span>}
          </button>
        ))}
        {ws.isPaid && QUIZ_POOL[section] && list.length > 0 && (
          <Link href={`/quiz?pool=${QUIZ_POOL[section]}`} className="btn btn-secondary btn-sm">
            Quiz this section
          </Link>
        )}
      </div>

      <div className="divide-y rounded-lg border bg-card">
        {rows.length === 0 && (
          <p className="p-10 text-center text-sm text-muted-foreground">
            {ws.words.length === 0 ? (
              'No words have been added yet.'
            ) : query ? (
              'No words match your search.'
            ) : (
              empty[section]
            )}
          </p>
        )}
        {rows.map((w) => {
          const status = ws.mastered[w.word]
            ? 'mastered'
            : ws.history[w.word]?.status === 'weak'
              ? 'wrong'
              : ws.history[w.word]
                ? 'answered'
                : 'unseen';
          const shown = revealed(w.word);
          const fav = !!ws.favorites[w.word];
          return (
            <div key={w.masterId} className="flex items-center">
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-4 px-4 py-3 text-left hover:bg-[var(--accent-soft)]"
                aria-label={`${w.word}: open the card`}
                onClick={() => setOpen(w)}
              >
                <span className="w-10 font-mono text-xs text-muted-foreground">{String(w.masterId).padStart(2, '0')}</span>
                <span className="min-w-0 flex-1">
                  <b className="block text-sm">{w.word}</b>
                  {shown ? (
                    <span lang="bn" className="block font-bangla text-sm text-muted-foreground">
                      {w.meaningBn}
                    </span>
                  ) : (
                    <span className="block text-xs text-muted-foreground">
                      {status === 'wrong' ? '↻ Tap to try again' : '🔒 Tap to answer and see the meaning'}
                    </span>
                  )}
                </span>
                <span
                  className={`text-xs font-semibold ${
                    status === 'mastered' || status === 'answered' ? 'text-success' : status === 'wrong' ? 'text-warning' : 'text-muted-foreground'
                  }`}
                >
                  {status === 'mastered' ? '● Mastered' : status === 'wrong' ? '● Wrong' : status === 'answered' ? '✓ Answered' : '○ Unseen'}
                </span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon mr-2"
                aria-pressed={fav}
                aria-label={fav ? `Remove ${w.word} from favourites` : `Add ${w.word} to favourites`}
                onClick={() => void ws.toggleFavorite(w.word)}
              >
                <Star size={18} fill={fav ? 'currentColor' : 'none'} className={fav ? 'text-warning' : 'text-muted-foreground'} />
              </button>
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex items-center justify-between">
        <button type="button" className="btn btn-ghost" disabled={!safe} onClick={() => setPage(safe - 1)}>
          Previous
        </button>
        <span className="font-mono text-xs text-muted-foreground">
          Page {safe + 1} of {pages} ({list.length ? safe * PAGE + 1 : 0}–{Math.min((safe + 1) * PAGE, list.length)})
        </span>
        <button type="button" className="btn btn-ghost" disabled={safe + 1 >= pages} onClick={() => setPage(safe + 1)}>
          Next
        </button>
      </div>
      {!ws.isPaid && locked > 0 && (
        <button type="button" className="btn btn-outline mt-5 h-auto w-full flex-col gap-1 py-4" onClick={ws.openPaywall}>
          <span>🔒 {locked} more words are locked</span>
          <span className="text-sm font-normal text-muted-foreground">Unlock all {ws.totalWords} words with a pass →</span>
        </button>
      )}
    </div>
  );
}
