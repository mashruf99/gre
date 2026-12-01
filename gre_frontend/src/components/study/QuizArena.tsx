'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { apiJson } from '@/lib/api';
import { FORMATS, LETTERS, buildQuestion, inPile, shuffle, type Pile, type Question, type QuizFormat } from '@/lib/words';
import { Definition } from './Definition';
import { JijiBar, type JijiState } from './Jiji';
import { useWs, type QuizResult } from './Workspace';

type Answer = { id: number; format: QuizFormat; answer: string };
type Session = { id: string; deadline: number };

export function QuizArena() {
  const ws = useWs();
  const params = useSearchParams();
  const poolParam = params.get('pool');
  const wantsTrial = params.get('trial') === '1';

  const [letters, setLetters] = useState<string[]>([]);
  const [pool, setPool] = useState<Pile>(poolParam === 'weak' || poolParam === 'learned' ? poolParam : 'all');
  const [len, setLen] = useState(20);
  const [format, setFormat] = useState<QuizFormat | 'mixed'>('mixed');
  const [qs, setQs] = useState<Question[] | null>(null);
  const [i, setI] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [result, setResult] = useState<QuizResult | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trial, setTrial] = useState(false);
  const [jiji, setJiji] = useState<{ s: JijiState; m: string }>({ s: 'IDLE', m: 'Pick your hand. Beat the clock, one word at a time.' });
  const answers = useRef<Answer[]>([]);
  const [answerLog, setAnswerLog] = useState<Answer[]>([]);
  const session = useRef<Session | null>(null);
  const ending = useRef(false);

  const trialMode = !ws.isPaid || wantsTrial;
  const { trialSize, trialSeconds, secondsPerQuestion, bonusScore, maxQuiz } = ws.rules;
  const trialCount = Math.min(trialSize, ws.trialHand.length);

  const candidates = trialMode
    ? ws.trialHand
    : ws.words.filter((w) => (!letters.length || letters.includes(w.word[0] ?? '')) && inPile(w, pool, ws.history, ws.mastered));

  const start = async () => {
    const picks = trialMode ? ws.trialHand.slice(0, trialCount) : shuffle(candidates).slice(0, Math.min(len, maxQuiz));
    if (!picks.length) return;
    setBusy(true);
    // The server picks each question's format (and scores by it).
    let formats: Record<string, QuizFormat> = {};
    try {
      const d = await apiJson<{ id: string; deadline: string; formats: Record<string, QuizFormat> }>('/study/quiz/start', {
        method: 'POST',
        body: JSON.stringify({ ids: picks.map((w) => w.masterId), trial: trialMode, format }),
      });
      session.current = { id: d.id, deadline: new Date(d.deadline).getTime() };
      formats = d.formats ?? {};
    } catch (err) {
      if ((err as { status?: number }).status === 401) {
        setBusy(false);
        ws.sessionEnded();
        return;
      }
      toast.error((err as Error).message || 'Could not start this hand. Please try again.');
      setBusy(false);
      return;
    }
    setBusy(false);
    answers.current = [];
    setAnswerLog([]);
    ending.current = false;
    const distractors = ws.words.length >= 4 ? ws.words : ws.freeWords;
    setTrial(trialMode);
    setQs(
      picks.map((w) => buildQuestion(w, formats[w.masterId] ?? 'definition', distractors))
    );
    setI(0);
    setResult(null);
    setSaveError(false);
    setRemaining(trialMode ? trialSeconds : picks.length * secondsPerQuestion);
    ws.setQuizActive(true);
    setJiji({ s: 'HONESTY CHECK', m: 'The clock is running. Trust your preparation.' });
  };

  const finish = useCallback(async () => {
    if (ending.current || !session.current) return;
    ending.current = true;
    setFinishing(true);
    setSaveError(false);
    try {
      const r = await apiJson<QuizResult>('/study/quiz/finish', {
        method: 'POST',
        body: JSON.stringify({ session: session.current.id, answers: answers.current, progress: ws.progress() }),
      });
      ws.applyQuiz(r, trial);
      ws.setQuizActive(false);
      setResult(r);
      const good = r.total ? r.score / r.total >= 0.75 : false;
      setJiji({
        s: good ? 'CORRECT!' : 'STUDY MODE',
        m: r.bonus && trial ? 'Winning hand! Your extra month is unlocked.' : 'Hand complete. Your correct answers are now Mastered.',
      });
    } catch (err) {
      ending.current = false;
      if ((err as { status?: number }).status === 401) {
        ws.sessionEnded();
        return;
      }
      setSaveError(true);
      toast.error('Your score could not sync. Keep this page open and retry.');
    } finally {
      setFinishing(false);
    }
  }, [trial, ws]);

  // The clock follows the server's deadline, not a local countdown.
  useEffect(() => {
    if (!qs || result || saveError) return;
    const t = setInterval(() => {
      const n = Math.max(0, Math.ceil(((session.current?.deadline ?? 0) - Date.now()) / 1000));
      setRemaining(n);
      if (n === 0) void finish();
    }, 250);
    return () => clearInterval(t);
  }, [qs, result, saveError, finish]);

  useEffect(() => () => ws.setQuizActive(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (o: string) => {
    const q = qs?.[i];
    if (!q || remaining <= 0 || ending.current) return;
    answers.current.push({ id: q.word.masterId, format: q.format, answer: o });
    setAnswerLog([...answers.current]);
    if (i + 1 === qs!.length) {
      void finish();
      return;
    }
    setI(i + 1);
    setJiji({ s: 'HONESTY CHECK', m: 'Answer saved. Results come at the end.' });
  };

  // ─── Setup ───
  if (!qs) {
    return (
      <div>
        <div className="study-title">
          <div>
            <h1>
              Alphabet Quiz <span className="text-primary">♥</span>
            </h1>
            <p>Your knowledge. Five formats. One winning hand.</p>
          </div>
          <span className="font-mono text-xs text-muted-foreground">TIMED MASTERY</span>
        </div>

        {trialMode ? (
          <div className="trial-banner">
            🎁 <b>Free assessment:</b> {trialCount} words in {Math.round(trialSeconds / 60)} minutes. Score {bonusScore}/{trialSize} or more
            to get <b>+1 month extra free</b> on any package.
            {ws.isPaid && (
              <>
                {' '}
                <Link href="/quiz" className="text-link">
                  Back to custom quizzes
                </Link>
              </>
            )}
          </div>
        ) : (
          <>
            <Section title="Target letters">
              <div className="flex flex-wrap gap-1">
                {LETTERS.map((l) => (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={letters.includes(l)}
                    className={`btn btn-sm w-8 p-0 font-mono ${letters.includes(l) ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setLetters(letters.includes(l) ? letters.filter((x) => x !== l) : [...letters, l])}
                  >
                    {l}
                  </button>
                ))}
                {letters.length > 0 && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLetters([])}>
                    Clear
                  </button>
                )}
              </div>
            </Section>
            <Section title="Pool">
              <Chips
                value={pool}
                onChange={(v) => setPool(v as Pile)}
                items={[
                  ['all', 'All cards'],
                  ['weak', 'Practice pile'],
                  ['learned', 'Mastered'],
                  ['unlearned', 'Not mastered'],
                ]}
              />
            </Section>
            <Section title="Hand size">
              <Chips value={String(len)} onChange={(v) => setLen(Number(v))} items={[10, 20, 30, 50].map((n) => [String(n), String(n)])} />
            </Section>
          </>
        )}

        <Section title="Question format">
          <Chips value={format} onChange={(v) => setFormat(v as QuizFormat | 'mixed')} items={FORMATS.map((f) => [f.id, f.label])} />
        </Section>

        <button type="button" className="btn btn-primary btn-lg" disabled={busy || !candidates.length} onClick={start}>
          {busy
            ? 'Dealing…'
            : trialMode
              ? `Start ${trialCount}-word assessment · ${Math.floor(trialSeconds / 60)}:${String(trialSeconds % 60).padStart(2, '0')}`
              : candidates.length
                ? `Deal ${Math.min(len, candidates.length)} questions`
                : 'No words in this pool'}
        </button>
        {!trialMode && candidates.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            {secondsPerQuestion} seconds per question · {candidates.length} words available
          </p>
        )}
      </div>
    );
  }

  // ─── Result ───
  if (result || finishing || saveError) {
    const score = result?.score ?? 0;
    const total = result?.total ?? qs.length;
    const missed = result ? qs.filter((q) => !answerLog.some((a) => a.id === q.word.masterId && a.answer === q.answer)) : [];
    return (
      <div className="quiz-frame text-center">
        <JijiBar state={jiji.s} message={jiji.m} />
        {result ? (
          <>
            <div className="py-6 font-display text-5xl text-accent-bright">
              {score}
              <span className="text-3xl text-muted-foreground"> / {total}</span>
            </div>
            <p className="text-sm text-muted-foreground">
              {Math.round((score / Math.max(1, total)) * 100)}% correct · mastery saved
              {!result.inTime && ' · answers arrived after the clock ran out and were not counted'}
            </p>
            {trial && result.bonus && <div className="trial-banner mt-5">🎉 Assessment bonus · <b>+1 month extra free</b> on your next package</div>}
          </>
        ) : (
          <p className="py-10 text-sm text-muted-foreground">{finishing ? 'Scoring your hand…' : 'Your score has not synced yet.'}</p>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {saveError ? (
            <button type="button" className="btn btn-primary" onClick={() => void finish()}>
              Retry score sync
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-primary"
                disabled={finishing}
                onClick={() => {
                  setQs(null);
                  setResult(null);
                }}
              >
                New hand
              </button>
              {trial && !ws.isPaid && (
                <button type="button" className="btn btn-outline" disabled={finishing} onClick={ws.openPaywall}>
                  View packages
                </button>
              )}
            </>
          )}
        </div>
        {missed.length > 0 && (
          <div className="mt-7 space-y-2 text-left">
            <h3 className="font-mono text-xs text-muted-foreground">REVIEW {missed.length} MISSED</h3>
            {missed.map((q) => (
              <div key={q.word.masterId} className="border-t py-3">
                <Definition w={q.word} />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ─── Question ───
  const q = qs[i];
  if (!q) return null;
  return (
    <div>
      <div className="flex items-center justify-between font-mono text-xs text-muted-foreground">
        <span>
          QUESTION {i + 1} / {qs.length}
        </span>
        <span className={remaining < 30 ? 'text-destructive' : 'text-primary'} role="timer" aria-label={`${remaining} seconds left`}>
          ⏱ {String(Math.floor(remaining / 60)).padStart(2, '0')}:{String(remaining % 60).padStart(2, '0')}
        </span>
        <span>{answerLog.length} ANSWERED</span>
      </div>
      <div className="quiz-frame">
        <JijiBar state={jiji.s} message={jiji.m} />
        <p className="font-mono text-[10px] uppercase text-muted-foreground">{q.sub}</p>
        <h2
          className={`my-6 break-words ${
            q.format === 'bangla' ? 'font-bangla text-3xl font-bold' : q.format === 'blank' ? 'text-xl leading-relaxed' : 'font-display text-3xl font-bold'
          }`}
        >
          {q.prompt}
        </h2>
        <div className="grid gap-2">
          {q.options.map((o, k) => (
            <button key={`${i}-${k}`} type="button" className="btn btn-outline quiz-answer" onClick={() => choose(o)}>
              <span className="font-mono text-xs text-muted-foreground">{String.fromCharCode(65 + k)}.</span>
              {o}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="quiz-section">
      <h2>{title.toUpperCase()}</h2>
      {children}
    </section>
  );
}

function Chips({ value, onChange, items }: { value: string; onChange: (v: string) => void; items: string[][] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={value === v} className={`btn btn-outline btn-sm ${value === v ? 'is-on' : ''}`} onClick={() => onChange(v!)}>
          {l}
        </button>
      ))}
    </div>
  );
}
