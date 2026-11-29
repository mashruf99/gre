'use client';

import { Volume2 } from 'lucide-react';
import { speak } from '@/lib/device';
import type { Word } from '@/lib/words';

export function Definition({ w }: { w: Word }) {
  return (
    <div className="flex flex-1 flex-col gap-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-2xl font-bold break-words">{w.word}</h3>
        <span className="font-mono text-[10px] text-muted-foreground">{w.pos}</span>
        <button type="button" className="btn btn-ghost btn-icon" aria-label={`Pronounce ${w.word}`} onClick={() => speak(w.word)}>
          <Volume2 size={18} />
        </button>
      </div>
      {w.meaningBn && <p className="font-bangla text-2xl font-bold leading-snug text-accent-bright">{w.meaningBn}</p>}
      {w.meaningEn && <p className="leading-relaxed">{w.meaningEn}</p>}
      <p className="text-xs">
        <b className="text-success">Synonyms: </b>
        {w.syn || '—'}
      </p>
      <p className="text-xs">
        <b className="text-destructive">Antonyms: </b>
        {w.ant || '—'}
      </p>
      {w.sentence && (
        <blockquote className="border-l-2 border-primary pl-3 text-xs italic leading-relaxed text-muted-foreground">
          “{w.sentence}”
        </blockquote>
      )}
    </div>
  );
}
