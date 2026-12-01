'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Lock, Shuffle, SlidersHorizontal, Volume2 } from 'lucide-react';
import { burstConfetti, recordAction, speak } from '@/lib/device';
import { FORMATS, LETTERS, QUIZ_MODES, buildQuestion, inPile, shuffle, type Pile, type QuizFormat } from '@/lib/words';
import { Definition } from './Definition';
import { JijiBar, type JijiState } from './Jiji';
import { StudyMetrics } from './StudyMetrics';
import { WelcomeCard } from './WelcomeCard';
import { useWs } from './Workspace';

type Face = 'front' | 'mcq' | 'def';

export function StudyDeck() {
  const ws = useWs();
  const [letter, setLetter] = useState('ALL');
  const [pile, setPile] = useState<Pile>('all');
  const [search, setSearch] = useState('');
  // The kind of check behind "I know it", kept between visits.
  const [format, setFormat] = useState<QuizFormat | 'mixed'>(() => {
    try {
      const v = localStorage.getItem('gre_deck_format');
      return FORMATS.some((f) => f.id === v) ? (v as QuizFormat | 'mixed') : 'definition';
    } catch {
      return 'definition';
    }
  });
  const [face, setFace] = useState<Face>('front');
  const [picked, setPicked] = useState<string | null>(null);
  const [random, setRandom] = useState(false);
  const [seed, setSeed] = useState(1);
  const [direction, setDirection] = useState<'left' | 'right'>('right');
  const [jiji, setJiji] = useState<{ s: JijiState; m: string }>({ s: 'IDLE', m: 'Ready? One word at a time.' });
  const touch = useRef<{ x: number; y: number } | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const knownRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const keysRef = useRef<(e: KeyboardEvent) => void>(() => {});

  const open = ws.rules.openCards;
  // Free accounts study the free cards (the same ones the free test uses).
  const base = useMemo(() => (ws.isPaid ? ws.words : ws.freeWords.slice(0, open)), [ws.isPaid, ws.words, ws.freeWords, open]);
  const filtered = letter !== 'ALL' || pile !== 'all' || search.trim() !== '';
  // Open at ?card=N (from Learning progress), else where the student left off.
  const cardParam = Number(useSearchParams().get('card'));
  const [idx, setIdx] = useState(() => {
    const want = cardParam > 0 ? cardParam : ws.profile.lastMasterId;
    return Math.max(0, base.findIndex((w) => w.masterId === want));
  });
  const freeLetters = useMemo(() => new Set(base.map((w) => w.word[0])), [base]);

  const deck = useMemo(() => {
    const s = search.trim().toLowerCase();
    const list = base.filter(
      (w) =>
        (letter === 'ALL' || w.word.startsWith(letter)) &&
        (!s || `${w.word} ${w.meaningEn ?? ''} ${w.meaningBn ?? ''}`.toLowerCase().includes(s)) &&
        inPile(w, pile, ws.history, ws.mastered)
    );
    return random ? shuffle(list, seed) : list;
  }, [base, letter, pile, search, ws.history, ws.mastered, random, seed]);

  const safe = Math.min(idx, Math.max(0, deck.length - 1));
  const card = deck[safe];
  // The check for this card. "Mixed" picks a format per card (stable while
  // the card is on screen); a format the word has no data for falls back to
  // a definition match, as in quizzes.
  const q = useMemo(() => {
    if (!card) return null;
    const f = format === 'mixed' ? (QUIZ_MODES[(card.masterId * 7 + seed) % QUIZ_MODES.length] ?? 'definition') : format;
    return buildQuestion(card, f, ws.words.length >= 4 ? ws.words : ws.freeWords);
  }, [card, format, seed, ws.words, ws.freeWords]);
  const options = q?.options ?? [];
  // Fill in the blank and Bangla → English ask for the word itself, so the
  // front shows the clue instead of the word.
  const clueFront = q?.format === 'blank' || q?.format === 'bangla';

  // The flip to the definition after an honesty check. Cleared whenever the
  // card changes, or it would flip the NEXT card and show its answer.
  const flipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (flipTimer.current) clearTimeout(flipTimer.current);
  }, []);

  const reset = () => {
    if (flipTimer.current) clearTimeout(flipTimer.current);
    flipTimer.current = null;
    setFace('front');
    setPicked(null);
  };

  const go = (d: number) => {
    if (!card || !deck.length) return;
    // The end of the free cards offers a pass; the end of a filtered pile
    // just goes round again.
    if (!ws.isPaid && !filtered && d > 0 && safe === deck.length - 1) {
      ws.openPaywall();
      return;
    }
    const n = (safe + d + deck.length) % deck.length;
    setIdx(n);
    setDirection(d > 0 ? 'right' : 'left');
    reset();
    setJiji({ s: 'IDLE', m: 'New card. What does it mean?' });
    const next = deck[n];
    if (next) ws.saveLastCard(next.masterId);
  };

  const goRef = useRef(go);
  useEffect(() => {
    goRef.current = go;
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select,dialog')) return;
      if (e.key === 'ArrowRight' && recordAction()) goRef.current(1);
      if (e.key === 'ArrowLeft' && recordAction()) goRef.current(-1);
      keysRef.current(e);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const pick = (o: string, e?: React.MouseEvent) => {
    if (!card || picked) return;
    const right = o === q?.answer;
    setPicked(o);
    ws.mark(card.word, right ? 'learned' : 'weak');
    if (right) {
      burstConfetti(e?.clientX, e?.clientY);
      setJiji({ s: 'CORRECT!', m: 'Honesty check passed! A timed quiz makes it officially Mastered.' });
    } else {
      setJiji({ s: 'MISSED!', m: 'Not quite. This card goes into Wrong answers.' });
    }
    flipTimer.current = setTimeout(() => {
      flipTimer.current = null;
      setFace('def');
    }, 750);
  };

  const known = () => {
    if (!card) return;
    if (!q?.answer) {
      setFace('def');
      return;
    }
    setFace('mcq');
    setJiji({ s: 'HONESTY CHECK', m: clueFront ? 'Prove it. Which word is it?' : `Prove it. ${q.sub} for ${card.word}?` });
  };
  const unknown = () => {
    if (!card) return;
    // Not an attempt: the word stays Unseen until it is actually answered.
    ws.skip();
    setFace('def');
    setJiji({ s: 'STUDY MODE', m: 'Read it slowly. Try this card again when you are ready.' });
  };

  // Desktop shortcuts: K known, U unknown, 1-4 answer, Esc back to the front.
  useEffect(() => {
    keysRef.current = (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (face === 'front' && k === 'k') known();
      else if (face === 'front' && k === 'u') unknown();
      else if (face === 'mcq' && /^[1-4]$/.test(k) && options[Number(k) - 1]) pick(options[Number(k) - 1]!);
      else if (face !== 'front' && k === 'escape') reset();
    };
  });

  // Focus follows the card: the back face when it turns over, the Known
  // button when it turns back, so keyboard and screen-reader users are not
  // dropped onto the page body.
  const flippedOnce = useRef(false);
  useEffect(() => {
    if (face === 'front') {
      if (flippedOnce.current) knownRef.current?.focus({ preventScroll: true });
      return;
    }
    flippedOnce.current = true;
    const t = setTimeout(() => {
      const el = backRef.current?.querySelector<HTMLElement>('[data-card-heading]');
      el?.focus({ preventScroll: true });
    }, 60);
    return () => clearTimeout(t);
  }, [face]);

  const filter = (fn: () => void) => {
    fn();
    setIdx(0);
    reset();
  };

  const status = card
    ? ws.mastered[card.word]
      ? { cls: 'text-success', label: '● Mastered' }
      : ws.history[card.word]?.status === 'weak'
        ? { cls: 'text-warning', label: '● Wrong answer' }
        : ws.history[card.word]
          ? { cls: 'text-muted-foreground', label: '○ Reviewed' }
          : { cls: 'text-muted-foreground', label: '○ Unseen' }
    : null;

  return (
    <div>
      <div className="study-title">
        <div>
          <h1>
            Word Deck <span className="text-accent-bright">♠</span>
          </h1>
          <p>Flip a card, say whether you know it, then prove it.</p>
        </div>
        <button
          type="button"
          className="btn btn-outline mobile-only"
          aria-expanded={toolsOpen}
          aria-controls="deck-tools"
          onClick={() => setToolsOpen(!toolsOpen)}
        >
          <SlidersHorizontal size={16} /> {toolsOpen ? 'Hide' : 'Filters & stats'}
        </button>
      </div>

      <WelcomeCard />

      <div id="deck-tools" className={`deck-tools ${toolsOpen ? 'open' : ''}`}>
      <StudyMetrics />

      <div className="alphabet-strip no-scrollbar" role="group" aria-label="Filter by first letter">
        {['ALL', ...LETTERS].map((l) => {
          const locked = !ws.isPaid && l !== 'ALL' && !freeLetters.has(l);
          return (
            <button
              key={l}
              type="button"
              aria-pressed={letter === l}
              aria-label={locked ? `${l} (locked)` : l}
              className={`btn ${letter === l ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => (locked ? ws.openPaywall() : filter(() => setLetter(l)))}
            >
              {l}
              {locked && <Lock size={10} aria-hidden />}
            </button>
          );
        })}
      </div>

      <div className="study-controls">
        <input
          className="field w-48"
          aria-label="Search word or meaning"
          placeholder="Search word or meaning…"
          value={search}
          onChange={(e) => filter(() => setSearch(e.target.value))}
        />
        <select className="select" aria-label="Pile" value={pile} onChange={(e) => filter(() => setPile(e.target.value as Pile))}>
          <option value="all">All cards</option>
          <option value="unlearned">Unlearned</option>
          <option value="weak">Wrong answers</option>
          <option value="learned">Mastered</option>
        </select>
        <select
          className="select"
          aria-label="Question format"
          value={format}
          onChange={(e) => {
            const v = e.target.value as QuizFormat | 'mixed';
            setFormat(v);
            reset();
            try {
              localStorage.setItem('gre_deck_format', v);
            } catch {
              // Private mode: the choice lasts for this visit.
            }
          }}
        >
          {FORMATS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() =>
            filter(() => {
              setLetter('ALL');
              setSearch('');
              setPile('unlearned');
            })
          }
        >
          ⚡ Unlearned only
        </button>
        <button
          type="button"
          aria-pressed={random}
          className={`btn ${random ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() =>
            filter(() => {
              setRandom(!random);
              setSeed(Date.now() % 2 ** 31);
            })
          }
        >
          <Shuffle size={14} /> Shuffle
        </button>
      </div>
      </div>

      {!ws.isPaid && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>
            Free cards · {deck.length ? safe + 1 : 0} of {deck.length}
          </span>
          <Link href="/quiz?trial=1" className="btn btn-ghost btn-sm">
            Take the free test →
          </Link>
        </div>
      )}

      <p className="sr-only" aria-live="polite">
        {card ? `Card ${safe + 1} of ${deck.length}: ${card.word}` : ''}
      </p>

      {!card ? (
        <div className="py-20 text-center text-muted-foreground">
          {ws.words.length === 0 ? 'No words yet. An admin needs to import the word list.' : 'No cards match these filters.'}
        </div>
      ) : (
        <>
          <div className="solitaire-board">
            <div className="side-pile left-talon" aria-hidden>
              {Array.from({ length: 6 }, (_, i) => (
                <i key={i}>♣</i>
              ))}
            </div>
            <div className="side-pile right-stock" aria-hidden>
              {Array.from({ length: 6 }, (_, i) => (
                <i key={i}>♠</i>
              ))}
            </div>
            <div
              key={card.masterId}
              className={`active-card deal-${direction}`}
              onTouchStart={(e) => {
                const t = e.touches[0];
                touch.current = t ? { x: t.clientX, y: t.clientY } : null;
              }}
              onTouchEnd={(e) => {
                const t = e.changedTouches[0];
                const start = touch.current;
                touch.current = null;
                // A swipe deals a card only when it is clearly sideways, and
                // never while answering the honesty check.
                if (!start || !t || face === 'mcq') return;
                const dx = t.clientX - start.x;
                const dy = t.clientY - start.y;
                if (Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(dy) && recordAction()) go(dx < 0 ? 1 : -1);
              }}
            >
              <JijiBar state={jiji.s} message={jiji.m} />
              <div className="flip-scene">
                <div className={`flip-inner ${face !== 'front' ? 'is-flipped' : ''}`}>
                  <div className="flip-face playing-face" aria-hidden={face !== 'front'} inert={face !== 'front'}>
                    <div className="flex items-start justify-between">
                      <span className="card-number">
                        {String(card.masterId).padStart(2, '0')}
                        <small aria-hidden>{['♠', '♥', '♣', '♦'][card.masterId % 4]}</small>
                      </span>
                      <div className="flex gap-2 font-mono text-xs">
                        {card.pos && <span className="rounded border bg-elevated px-2 py-1">{card.pos}</span>}
                        {status && <span className={`py-1 ${status.cls}`}>{status.label}</span>}
                      </div>
                    </div>
                    {clueFront && q ? (
                      <div className="word-center">
                        <p className="text-sm text-muted-foreground">{q.format === 'blank' ? 'Which word fills the blank?' : 'Which English word means this?'}</p>
                        <h2
                          lang={q.format === 'bangla' ? 'bn' : undefined}
                          className={q.format === 'bangla' ? 'font-bangla text-3xl font-bold text-center' : 'text-xl leading-relaxed text-center'}
                        >
                          {q.prompt}
                        </h2>
                        <p className="word-prompt">Do you know the word?</p>
                      </div>
                    ) : (
                      <div className="word-center">
                        <h2 className="card-word">{card.word}</h2>
                        <button type="button" className="btn btn-ghost btn-icon" aria-label={`Pronounce ${card.word}`} onClick={() => speak(card.word)}>
                          <Volume2 size={20} />
                        </button>
                        <p className="word-prompt">
                          {q?.format === 'synonym'
                            ? 'Do you know its closest synonym?'
                            : q?.format === 'antonym'
                              ? 'Do you know its opposite?'
                              : 'Do you know the exact meaning of this card?'}
                        </p>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                      <button ref={knownRef} type="button" className="btn btn-primary known-button h-12" onClick={known}>
                        I know it
                      </button>
                      <button type="button" className="btn btn-outline h-12" onClick={unknown}>
                        I don&apos;t know
                      </button>
                    </div>
                  </div>

                  <div ref={backRef} className="flip-face flip-back playing-face" aria-hidden={face === 'front'} inert={face === 'front'}>
                    {face === 'mcq' ? (
                      <>
                        <div className="mb-4 flex justify-between gap-3">
                          <span className="text-sm font-semibold text-[var(--accent-bright)]">{q?.sub ?? 'Which meaning is right?'}</span>
                          <h3
                            className={`font-bold ${clueFront ? (q?.format === 'bangla' ? 'font-bangla' : 'text-sm') : 'font-display'}`}
                            lang={q?.format === 'bangla' ? 'bn' : undefined}
                            tabIndex={-1}
                            data-card-heading
                          >
                            {clueFront ? q?.prompt : card.word}
                          </h3>
                        </div>
                        <div className="answer-grid my-auto">
                          {options.map((o, i) => (
                            <button
                              key={i}
                              type="button"
                              disabled={!!picked}
                              className={`btn btn-outline ${picked && o === q?.answer ? 'answer-right' : ''} ${picked === o && o !== q?.answer ? 'answer-wrong' : ''}`}
                              style={picked ? { opacity: 1 } : undefined}
                              onClick={(e) => pick(o, e)}
                              aria-keyshortcuts={String(i + 1)}
                            >
                              {String.fromCharCode(65 + i)}. {o}
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      <Definition w={card} />
                    )}
                    <div className="mt-4 flex gap-2">
                      <button type="button" className="btn btn-ghost flex-1" onClick={reset}>
                        ↩ Front
                      </button>
                      <button type="button" className="btn btn-primary flex-1" onClick={() => go(1)}>
                        Next card →
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between">
            <button type="button" className="btn btn-ghost" onClick={() => go(-1)}>
              <ChevronLeft size={16} /> Previous
            </button>
            <span className="font-mono text-xs text-muted-foreground">
              {safe + 1} / {deck.length}
            </span>
            <button type="button" className="btn btn-ghost" onClick={() => go(1)}>
              Next <ChevronRight size={16} />
            </button>
          </div>
          <p className="desktop-hint mt-2 text-center text-xs text-muted-foreground">
            Keys: <kbd>K</kbd> I know it · <kbd>U</kbd> I don&apos;t know · <kbd>1</kbd>–<kbd>4</kbd> answer · <kbd>←</kbd> <kbd>→</kbd> move · <kbd>Esc</kbd> front
          </p>
        </>
      )}
    </div>
  );
}
