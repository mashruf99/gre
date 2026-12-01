'use client';

import { useState } from 'react';
import { Star, Volume2 } from 'lucide-react';
import { Modal } from '@/components/kit/Modal';
import { burstConfetti, speak } from '@/lib/device';
import { meaningOptions, type Word } from '@/lib/words';
import { Definition } from './Definition';
import { useWs } from './Workspace';

type Face = 'front' | 'mcq' | 'def';

/**
 * One card from the word list, with the same attempt as the Word Deck:
 * "I know it" opens a four-option check, a right answer unlocks the meaning
 * in Learning progress, a wrong one puts the word in Wrong answers, and
 * "I don't know" leaves it Unseen. A word already answered opens on its meaning, with a
 * button to test it again.
 */
export function WordCardDialog({ word, onClose }: { word: Word; onClose: () => void }) {
  const ws = useWs();
  const known = !!ws.mastered[word.word] || ws.history[word.word]?.status === 'learned';
  const [face, setFace] = useState<Face>(known ? 'def' : 'front');
  const [options, setOptions] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const fav = !!ws.favorites[word.word];
  const right = picked !== null && picked === word.meaningEn;

  const attempt = () => {
    if (!word.meaningEn) {
      setFace('def');
      return;
    }
    setOptions(meaningOptions(word, ws.words.length >= 4 ? ws.words : ws.freeWords));
    setPicked(null);
    setFace('mcq');
  };

  const pick = (o: string, e: React.MouseEvent) => {
    if (picked) return;
    setPicked(o);
    const ok = o === word.meaningEn;
    ws.mark(word.word, ok ? 'learned' : 'weak');
    if (ok) burstConfetti(e.clientX, e.clientY);
  };

  const status = ws.mastered[word.word]
    ? { cls: 'text-success', label: '● Mastered' }
    : ws.history[word.word]?.status === 'weak'
      ? { cls: 'text-warning', label: '● Wrong answer' }
      : ws.history[word.word]
        ? { cls: 'text-success', label: '✓ Answered' }
        : { cls: 'text-muted-foreground', label: '○ Unseen' };

  return (
    <Modal
      open
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <span className="font-mono text-base text-accent-bright">#{word.masterId}</span> {word.word}
        </span>
      }
      description={
        <span className="flex flex-wrap items-center gap-3">
          {word.pos && <span className="font-mono">{word.pos}</span>}
          <span className={status.cls}>{status.label}</span>
        </span>
      }
    >
      <div className="flex gap-2">
        <button type="button" className="btn btn-outline btn-sm" onClick={() => speak(word.word)} aria-label={`Pronounce ${word.word}`}>
          <Volume2 size={16} /> Listen
        </button>
        <button type="button" className="btn btn-outline btn-sm" aria-pressed={fav} onClick={() => void ws.toggleFavorite(word.word)}>
          <Star size={16} fill={fav ? 'currentColor' : 'none'} className={fav ? 'text-warning' : ''} />
          {fav ? 'Favourite' : 'Add to favourites'}
        </button>
      </div>

      {face === 'front' && (
        <div className="flex flex-col gap-4 py-2">
          <p className="text-sm text-muted-foreground">Do you know the exact meaning of this word?</p>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="btn btn-primary known-button h-12" onClick={attempt}>
              I know it
            </button>
            <button
              type="button"
              className="btn btn-outline h-12"
              onClick={() => {
                // Not an attempt: the word stays where it was (Unseen if never answered).
                ws.skip();
                setFace('def');
              }}
            >
              I don&apos;t know
            </button>
          </div>
        </div>
      )}

      {face === 'mcq' && (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold text-accent-bright">Which meaning is right?</p>
          <div className="answer-grid">
            {options.map((o, i) => (
              <button
                key={i}
                type="button"
                disabled={!!picked}
                style={picked ? { opacity: 1 } : undefined}
                className={`btn btn-outline ${picked && o === word.meaningEn ? 'answer-right' : ''} ${picked === o && !right ? 'answer-wrong' : ''}`}
                onClick={(e) => pick(o, e)}
              >
                {String.fromCharCode(65 + i)}. {o}
              </button>
            ))}
          </div>
          {picked && (
            <div className={`alert ${right ? 'alert-ok' : 'alert-error'}`} role="status">
              {right ? '✓ Correct! The meaning is now unlocked in Learning progress.' : '✕ Not quite. This word is now in Wrong answers, so you can try it again later.'}
            </div>
          )}
          {picked && (
            <button type="button" className="btn btn-primary self-start" onClick={() => setFace('def')}>
              See the full meaning
            </button>
          )}
        </div>
      )}

      {face === 'def' && (
        <div className="flex flex-col gap-4">
          <Definition w={word} />
          <button type="button" className="btn btn-outline self-start" onClick={attempt}>
            Test yourself again
          </button>
        </div>
      )}
    </Modal>
  );
}
