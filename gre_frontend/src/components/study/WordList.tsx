'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { inPile, type Pile } from '@/lib/words';
import { Definition } from './Definition';
import { useWs } from './Workspace';

const PAGE = 50;
const PILES: [Pile, string][] = [
  ['all', 'All words'],
  ['weak', 'Practice pile'],
  ['learned', 'Mastered'],
  ['unlearned', 'Unmastered'],
];

/** The searchable word table behind both Word Database and Learning History. */
export function WordList({ historyOnly = false }: { historyOnly?: boolean }) {
  const ws = useWs();
  const [query, setQuery] = useState('');
  const [pile, setPile] = useState<Pile>(historyOnly ? 'learned' : 'all');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<number | null>(null);

  const base = ws.isPaid ? ws.words : ws.words.slice(0, ws.rules.openCards);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return base.filter(
      (w) =>
        (!historyOnly || !!ws.history[w.word] || !!ws.mastered[w.word]) &&
        inPile(w, pile, ws.history, ws.mastered) &&
        (!q || `${w.word} ${w.meaningEn ?? ''} ${w.meaningBn ?? ''}`.toLowerCase().includes(q))
    );
  }, [base, historyOnly, pile, query, ws.history, ws.mastered]);

  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const safe = Math.min(page, pages - 1);
  const rows = list.slice(safe * PAGE, safe * PAGE + PAGE);

  return (
    <div>
      <div className="study-title">
        <div>
          <h1>
            {historyOnly ? 'Learning History' : 'Word Database'} <span className="text-primary">{historyOnly ? '♣' : '♦'}</span>
          </h1>
          <p>{historyOnly ? 'Your verified mastery and the words to revisit.' : 'Every word on your study table.'}</p>
        </div>
        <span className="font-mono text-xs text-muted-foreground">{list.length} WORDS</span>
      </div>

      <input
        className="field"
        aria-label="Search words or meanings"
        placeholder="Search word or meaning…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setPage(0);
        }}
      />
      <div className="my-4 flex flex-wrap gap-2">
        {PILES.map(([v, l]) => (
          <button
            key={v}
            type="button"
            aria-pressed={pile === v}
            className={`btn btn-outline btn-sm ${pile === v ? 'is-on' : ''}`}
            onClick={() => {
              setPile(v);
              setPage(0);
            }}
          >
            {l}
          </button>
        ))}
        <Link href={`/quiz?pool=${pile === 'weak' ? 'weak' : pile === 'learned' ? 'learned' : 'all'}`} className="btn btn-secondary btn-sm">
          Quiz this pile
        </Link>
      </div>

      <div className="divide-y rounded-lg border bg-card">
        {rows.length === 0 && (
          <p className="p-10 text-center text-sm text-muted-foreground">
            {ws.words.length === 0 ? 'No words have been added yet.' : 'No words in this pile yet.'}
          </p>
        )}
        {rows.map((w) => {
          const status = ws.mastered[w.word] ? 'mastered' : ws.history[w.word]?.status === 'weak' ? 'practice' : ws.history[w.word] ? 'reviewed' : 'unseen';
          return (
            <div key={w.masterId}>
              <button
                type="button"
                aria-expanded={open === w.masterId}
                className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-[var(--accent-soft)]"
                onClick={() => setOpen(open === w.masterId ? null : w.masterId)}
              >
                <span className="w-10 font-mono text-xs text-muted-foreground">{String(w.masterId).padStart(2, '0')}</span>
                <span className="min-w-0 flex-1">
                  <b className="block text-sm">{w.word}</b>
                  <span className="block font-bangla text-sm text-muted-foreground">{w.meaningBn}</span>
                </span>
                <span
                  className={`text-[10px] font-semibold ${
                    status === 'mastered' ? 'text-success' : status === 'practice' ? 'text-warning' : 'text-muted-foreground'
                  }`}
                >
                  {status === 'mastered' ? '● Mastered' : status === 'practice' ? '● Practice' : status === 'reviewed' ? '○ Reviewed' : '○ Unseen'}
                </span>
              </button>
              {open === w.masterId && (
                <div className="border-t p-5">
                  <Definition w={w} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex items-center justify-between">
        <button type="button" className="btn btn-ghost btn-sm" disabled={!safe} onClick={() => setPage(safe - 1)}>
          Previous
        </button>
        <span className="font-mono text-[10px] text-muted-foreground">
          Page {safe + 1} of {pages} ({list.length ? safe * PAGE + 1 : 0}–{Math.min((safe + 1) * PAGE, list.length)})
        </span>
        <button type="button" className="btn btn-ghost btn-sm" disabled={safe + 1 >= pages} onClick={() => setPage(safe + 1)}>
          Next
        </button>
      </div>
      {!ws.isPaid && (
        <button type="button" className="btn btn-outline mt-5 w-full" onClick={ws.openPaywall}>
          Unlock all {ws.totalWords} words →
        </button>
      )}
    </div>
  );
}
