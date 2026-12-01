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
  const [pool, setPool] = useState<Pile>(
    poolParam === 'weak' || poolParam === 'learned' || poolParam === 'unlearned' ? poolParam : 'all'
  );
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
  const [jiji, setJiji] = useState<{ s: JijiState; m: string }>({ s: 'IDLE', m: 'Pick your settings and start. One word at a time.' });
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
      toast.error((err as Error).message || 'Could not start the quiz. Please try again.');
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
        m: r.bonus && trial ? 'Great score! Your extra month is unlocked.' : 'Done. Your correct answers are now Mastered.',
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

  // Closing or reloading the tab mid-quiz loses it, so the browser asks first.
  const running = !!qs && !result && !finishing;
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [running]);

  // Each new question takes focus, so screen readers read it and the next
  // tap cannot land on a stale button.
  const promptRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (qs && !result) promptRef.current?.focus({ preventScroll: true });
  }, [i, qs, result]);

  // A short pause after each answer: a quick double tap must not answer the
  // next question too, and the student sees which option they picked.
  const [chosen, setChosen] = useState<string | null>(null);
  // A ref, not state: two taps in the same instant both see the same state.
  const answering = useRef(false);
  const choose = (o: string) => {
    const q = qs?.[i];
    if (!q || remaining <= 0 || ending.current || answering.current) return;
    answering.current = true;
    answers.current.push({ id: q.word.masterId, format: q.format, answer: o });
    setAnswerLog([...answers.current]);
    setChosen(o);
    setTimeout(() => {
      answering.current = false;
      setChosen(null);
      if (i + 1 === qs!.length) {
        void finish();
        return;
      }
      setI(i + 1);
      setJiji({ s: 'HONESTY CHECK', m: 'Answer saved. Results come at the end.' });
    }, 300);
  };

  const warning = remaining === 60 ? 'One minute left.' : remaining === 10 ? 'Ten seconds left.' : '';

  // ─── Setup ───
  if (!qs) {
    return (
      <div>
        <div className="study-title">
          <div>
            <h1>
              {trialMode ? 'Free test' : 'Quiz'} <span className="text-accent-bright">♥</span>
            </h1>
            <p>{trialMode ? 'A timed test on the free cards.' : 'Timed questions. A right answer makes a word Mastered.'}</p>
          </div>
        </div>

        {trialMode ? (
          <>
            <div className="trial-banner">
              🎁 <b>{trialCount} words in {Math.round(trialSeconds / 60)} minutes.</b> Score {bonusScore}/{trialSize} or more and your
              first package gets <b>one extra month free</b>. You can take the test as often as you like; your best score counts.
              {ws.profile.trialQuizScore !== null && (
                <span className="mt-2 block font-mono text-sm">
                  Best score: {ws.profile.trialQuizScore}/{trialSize}
                  {ws.profile.earnedBonusMonth && ' · bonus month earned ✓'}
                </span>
              )}
              {ws.isPaid && (
                <span className="mt-2 block">
                  <Link href="/quiz" className="text-link">
                    Back to custom quizzes
                  </Link>
                </span>
              )}
            </div>
            {!ws.isPaid && (
              <p className="mt-3 text-sm text-muted-foreground">
                🔒 With a pass you can also quiz any letters or piles, 10 to 50 questions at a time.{' '}
                <button type="button" className="text-link" onClick={ws.openPaywall}>
                  See packages
                </button>
              </p>
            )}
          </>
        ) : (
          <>
            <Section title="Target letters">
              <div className="flex flex-wrap gap-1">
                {LETTERS.map((l) => (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={letters.includes(l)}
                    className={`btn quiz-letter p-0 font-mono ${letters.includes(l) ? 'btn-primary' : 'btn-secondary'}`}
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
                  ['weak', 'Wrong answers'],
                  ['learned', 'Mastered'],
                  ['unlearned', 'Not mastered'],
                ]}
              />
            </Section>
            <Section title="Number of questions">
              <Chips value={String(len)} onChange={(v) => setLen(Number(v))} items={[10, 20, 30, 50].map((n) => [String(n), String(n)])} />
            </Section>
          </>
        )}

        <Section title="Question format">
          <Chips value={format} onChange={(v) => setFormat(v as QuizFormat | 'mixed')} items={FORMATS.map((f) => [f.id, f.label])} />
        </Section>

        <button type="button" className="btn btn-primary btn-lg" disabled={busy || !candidates.length} onClick={start}>
          {busy
            ? 'Starting…'
            : trialMode
              ? `Start the ${trialCount}-word test · ${Math.floor(trialSeconds / 60)}:${String(trialSeconds % 60).padStart(2, '0')}`
              : candidates.length
                ? `Start ${Math.min(len, candidates.length)} questions`
                : 'No words in this pile'}
        </button>
        {!trialMode && candidates.length > 0 && (
          <p className="mt-2 text-sm text-muted-foreground">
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
    const given = new Map(answerLog.map((a) => [a.id, a.answer]));
    const missed = result ? qs.filter((q) => given.get(q.word.masterId) !== q.answer) : [];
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
              {Math.round((score / Math.max(1, total)) * 100)}% correct · your right answers are now Mastered
              {!result.inTime && '. Time ran out before these answers were saved, so they did not count.'}
            </p>
            {trial && result.bonus && <div className="trial-banner mt-5">🎉 Bonus earned: <b>one extra month free</b> on your first package</div>}
          </>
        ) : (
          <p className="py-10 text-sm text-muted-foreground">{finishing ? 'Scoring your answers…' : 'Your score has not been saved yet.'}</p>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {saveError ? (
            <button type="button" className="btn btn-primary" onClick={() => void finish()}>
              Try saving again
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
                {trial ? 'Take it again' : 'New quiz'}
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
            <h3 className="text-sm font-semibold text-muted-foreground">Review the {missed.length} you missed</h3>
            {missed.map((q) => (
              <div key={q.word.masterId} className="border-t py-3">
                <p className="mb-2 text-sm">
                  <span className="text-destructive">Your answer: {given.get(q.word.masterId) ?? 'no answer'}</span>
                  <span className="block text-success">Right answer: {q.answer}</span>
                </p>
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
      <div className="flex items-center justify-between font-mono text-sm text-muted-foreground">
        <span>
          Question {i + 1} / {qs.length}
        </span>
        <span className={remaining < 30 ? 'text-destructive' : 'text-[var(--accent-bright)]'} role="timer" aria-label={`${remaining} seconds left`}>
          ⏱ {String(Math.floor(remaining / 60)).padStart(2, '0')}:{String(remaining % 60).padStart(2, '0')}
        </span>
        <span>{answerLog.length} answered</span>
      </div>
      <p className="sr-only" aria-live="polite">
        {warning}
      </p>
      <div className="quiz-frame">
        <JijiBar state={jiji.s} message={jiji.m} />
        <p className="text-sm text-muted-foreground">{q.sub}</p>
        <h2
          ref={promptRef}
          tabIndex={-1}
          aria-label={`Question ${i + 1} of ${qs.length}: ${q.prompt}`}
          lang={q.format === 'bangla' ? 'bn' : undefined}
          className={`my-6 break-words outline-none ${
            q.format === 'bangla' ? 'font-bangla text-3xl font-bold' : q.format === 'blank' ? 'text-xl leading-relaxed' : 'font-display text-3xl font-bold'
          }`}
        >
          {q.prompt}
        </h2>
        <div className="grid gap-2">
          {q.options.map((o, k) => (
            <button
              key={`${i}-${k}`}
              type="button"
              disabled={chosen !== null}
              style={chosen !== null ? { opacity: 1 } : undefined}
              className={`btn btn-outline quiz-answer ${chosen === o ? 'border-primary! bg-[var(--accent-soft)]!' : ''}`}
              onClick={() => choose(o)}
            >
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
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Chips({ value, onChange, items }: { value: string; onChange: (v: string) => void; items: string[][] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={value === v} className={`btn btn-outline ${value === v ? 'is-on' : ''}`} onClick={() => onChange(v!)}>
          {l}
        </button>
      ))}
    </div>
  );
}
