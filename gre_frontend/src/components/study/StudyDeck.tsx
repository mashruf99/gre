'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Lock, Shuffle, Volume2 } from 'lucide-react';
import { burstConfetti, recordAction, speak } from '@/lib/device';
import { LETTERS, inPile, meaningOptions, shuffle, type Pile } from '@/lib/words';
import { Definition } from './Definition';
import { JijiBar, type JijiState } from './Jiji';
import { StudyMetrics } from './StudyMetrics';
import { useWs } from './Workspace';

type Face = 'front' | 'mcq' | 'def';

export function StudyDeck() {
  const ws = useWs();
  const [letter, setLetter] = useState('ALL');
  const [pile, setPile] = useState<Pile>('all');
  const [search, setSearch] = useState('');
  const [jump, setJump] = useState('');
  const [face, setFace] = useState<Face>('front');
  const [picked, setPicked] = useState<string | null>(null);
  const [random, setRandom] = useState(false);
  const [seed, setSeed] = useState(1);
  const [direction, setDirection] = useState<'left' | 'right'>('right');
  const [jiji, setJiji] = useState<{ s: JijiState; m: string }>({ s: 'IDLE', m: 'Ready for your next hand? One word at a time.' });
  const touch = useRef<number | null>(null);

  const open = ws.rules.openCards;
  const base = useMemo(() => (ws.isPaid ? ws.words : ws.words.slice(0, open)), [ws.isPaid, ws.words, open]);
  // Open where the student left off (the first deck is the unfiltered one).
  const [idx, setIdx] = useState(() => Math.max(0, base.findIndex((w) => w.masterId === ws.profile.lastMasterId)));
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
  const options = useMemo(() => (card ? meaningOptions(card, ws.words) : []), [card, ws.words]);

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
    if (!ws.isPaid && d > 0 && safe === deck.length - 1) {
      ws.openPaywall();
      return;
    }
    const n = (safe + d + deck.length) % deck.length;
    setIdx(n);
    setDirection(d > 0 ? 'right' : 'left');
    reset();
    setJiji({ s: 'IDLE', m: 'New card on the table. What does it mean?' });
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
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const pick = (o: string, e: React.MouseEvent) => {
    if (!card || picked) return;
    const right = o === card.meaningEn;
    setPicked(o);
    ws.mark(card.word, right ? 'learned' : 'weak');
    if (right) {
      burstConfetti(e.clientX, e.clientY);
      setJiji({ s: 'CORRECT!', m: 'Honesty check passed! A timed quiz makes it officially Mastered.' });
    } else {
      setJiji({ s: 'MISSED!', m: 'Not quite. This card goes into your practice pile.' });
    }
    flipTimer.current = setTimeout(() => {
      flipTimer.current = null;
      setFace('def');
    }, 750);
  };

  const filter = (fn: () => void) => {
    fn();
    setIdx(0);
    reset();
  };

  const status = card
    ? ws.mastered[card.word]
      ? { cls: 'text-success', label: '● Mastered' }
      : ws.history[card.word]?.status === 'weak'
        ? { cls: 'text-warning', label: '● Practice pile' }
        : ws.history[card.word]
          ? { cls: 'text-muted-foreground', label: '○ Reviewed' }
          : { cls: 'text-muted-foreground', label: '○ Unseen' }
    : null;

  return (
    <div>
      <div className="study-title">
        <div>
          <h1>
            Word Deck <span className="text-primary">♠</span>
          </h1>
          <p>Every card is a step closer to your winning hand.</p>
        </div>
        <span className="font-mono text-[10px] text-muted-foreground">{ws.isPaid ? 'PRO TABLE' : `${open} OPEN CARDS`}</span>
      </div>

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
              {locked && <Lock size={8} aria-hidden />}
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
          <option value="weak">Practice pile</option>
          <option value="learned">Mastered</option>
        </select>
        <input
          className="field w-20"
          aria-label="Card number"
          placeholder="Card #"
          inputMode="numeric"
          value={jump}
          onChange={(e) => setJump(e.target.value.replace(/\D/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.nextElementSibling as HTMLButtonElement)?.click()}
        />
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            const i = deck.findIndex((w) => w.masterId === Number(jump));
            if (i >= 0) {
              setIdx(i);
              reset();
            } else if (!ws.isPaid) ws.openPaywall();
          }}
        >
          Deal #
        </button>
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
          ⚡ First unlearned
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
          <Shuffle size={12} /> Shuffle
        </button>
      </div>

      {!ws.isPaid && (
        <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Free study hand · card {deck.length ? safe + 1 : 0} of {deck.length}
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={ws.openPaywall}>
            Take the bonus assessment →
          </button>
        </div>
      )}

      {!card ? (
        <div className="py-20 text-center text-muted-foreground">
          {ws.words.length === 0 ? 'No words yet — an admin needs to import the word list.' : 'No cards match this pile.'}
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
                touch.current = e.touches[0]?.clientX ?? null;
              }}
              onTouchEnd={(e) => {
                const x = e.changedTouches[0]?.clientX;
                if (touch.current !== null && x !== undefined && Math.abs(x - touch.current) > 60 && recordAction()) {
                  go(x < touch.current ? 1 : -1);
                }
                touch.current = null;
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
                      <div className="flex gap-2 font-mono text-[9px] uppercase">
                        {card.pos && <span className="rounded border bg-elevated px-2 py-1">{card.pos}</span>}
                        {status && <span className={`py-1 ${status.cls}`}>{status.label}</span>}
                      </div>
                    </div>
                    <div className="word-center">
                      <h2 className="card-word">{card.word}</h2>
                      <button type="button" className="btn btn-ghost btn-icon" aria-label={`Pronounce ${card.word}`} onClick={() => speak(card.word)}>
                        <Volume2 size={20} />
                      </button>
                      <p className="word-prompt">Do you know the exact meaning of this card?</p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        className="btn btn-primary known-button h-12"
                        onClick={() => {
                          if (!card.meaningEn) {
                            setFace('def');
                            return;
                          }
                          setFace('mcq');
                          setJiji({ s: 'HONESTY CHECK', m: `Prove your hand. What does ${card.word} mean?` });
                        }}
                      >
                        Known
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline h-12"
                        onClick={() => {
                          ws.mark(card.word, 'weak');
                          setFace('def');
                          setJiji({ s: 'STUDY MODE', m: 'Read it slowly. We’ll practise this card together.' });
                        }}
                      >
                        Unknown
                      </button>
                    </div>
                  </div>

                  <div className="flip-face flip-back playing-face" aria-hidden={face === 'front'} inert={face === 'front'}>
                    {face === 'mcq' ? (
                      <>
                        <div className="mb-4 flex justify-between gap-3">
                          <span className="font-mono text-[10px] text-primary">HONESTY CHECK</span>
                          <h3 className="font-display font-bold">{card.word}</h3>
                        </div>
                        <div className="answer-grid my-auto">
                          {options.map((o, i) => (
                            <button
                              key={i}
                              type="button"
                              disabled={!!picked}
                              className={`btn btn-outline ${picked && o === card.meaningEn ? 'answer-right' : ''} ${picked === o && o !== card.meaningEn ? 'answer-wrong' : ''}`}
                              style={picked ? { opacity: 1 } : undefined}
                              onClick={(e) => pick(o, e)}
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
                      <button type="button" className="btn btn-ghost btn-sm flex-1" onClick={reset}>
                        ↩ Flip to front
                      </button>
                      <button type="button" className="btn btn-primary btn-sm flex-1" onClick={() => go(1)}>
                        Deal next card →
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => go(-1)}>
              <ChevronLeft size={14} /> Previous
            </button>
            <span className="font-mono text-xs text-muted-foreground">
              {safe + 1} / {deck.length}
            </span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => go(1)}>
              Next <ChevronRight size={14} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
