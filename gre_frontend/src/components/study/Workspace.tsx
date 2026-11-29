'use client';

import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { apiFetch, apiJson } from '@/lib/api';
import { defaultExamDate, shuffle, todayKey, type History, type Word, type WordStatus } from '@/lib/words';

export type Plan = { months: number; bdt: number; label: string; best?: boolean };

export type Profile = {
  wordHistory: History;
  masteredWords: Record<string, string>;
  dailyLog: Record<string, number>;
  lastMasterId: number;
  targetExamDate: string | null;
  customDailyTarget: number | null;
  studySeconds: number;
  trialQuizScore: number | null;
  earnedBonusMonth: boolean;
  accessExpiresAt: string | null;
};

type StudyState = {
  user: { id: number; email: string; username: string };
  profile: Profile;
  isPaid: boolean;
  isAdmin: boolean;
  pendingPayment: boolean;
  totalWords: number;
  plans: Plan[];
  wallets: string[];
  walletNumber: string;
  rules: {
    openCards: number;
    trialSize: number;
    trialSeconds: number;
    secondsPerQuestion: number;
    maxQuiz: number;
    bonusScore: number;
  };
};

/** The fields the student writes themselves; everything else comes from the server. */
type LocalFields = Pick<Profile, 'wordHistory' | 'dailyLog' | 'lastMasterId' | 'targetExamDate' | 'customDailyTarget' | 'studySeconds'>;

export type QuizResult = {
  score: number;
  total: number;
  bonus: boolean;
  inTime: boolean;
  mastered: Record<string, string>;
  history: History;
};

type Ctx = StudyState & {
  words: Word[];
  examDate: string;
  history: History;
  mastered: Record<string, string>;
  dailyLog: Record<string, number>;
  /** The free cards (assessment pool). */
  freeWords: Word[];
  trialHand: Word[];
  dirty: boolean;
  mark: (word: string, status: WordStatus) => void;
  saveLastCard: (id: number) => void;
  setExamDate: (d: string) => void;
  setTarget: (n: number | null) => void;
  addStudyTime: (seconds: number) => void;
  progress: () => Partial<LocalFields>;
  applyQuiz: (r: QuizResult, trial: boolean) => void;
  sync: () => Promise<void>;
  reload: () => Promise<void>;
  quizActive: boolean;
  setQuizActive: (v: boolean) => void;
  paywallOpen: boolean;
  openPaywall: () => void;
  closePaywall: () => void;
};

const WsContext = createContext<Ctx | null>(null);

export function useWs() {
  const c = useContext(WsContext);
  if (!c) throw new Error('useWs outside WorkspaceProvider');
  return c;
}

const SYNC_INTERVAL = 120_000;
const bufferKey = (userId: number) => `gre_progress_${userId}`;

function pickLocal(p: Profile): LocalFields {
  return {
    wordHistory: p.wordHistory,
    dailyLog: p.dailyLog,
    lastMasterId: p.lastMasterId,
    targetExamDate: p.targetExamDate,
    customDailyTarget: p.customDailyTarget,
    studySeconds: p.studySeconds,
  };
}

export function FullMessage({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center text-sm text-muted-foreground">
      <p>{text}</p>
      {action}
    </div>
  );
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<StudyState | null>(null);
  const [words, setWords] = useState<Word[] | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [quizActive, setQuizActive] = useState(false);
  const [paywallOpen, setPaywallOpen] = useState(false);

  const ref = useRef<Profile | null>(null);
  const dirtyRef = useRef(false);
  const revision = useRef(0);
  const syncing = useRef(false);
  const quizRef = useRef(false);
  useEffect(() => {
    quizRef.current = quizActive;
  }, [quizActive]);

  const load = useCallback(async () => {
    try {
      const [s, w] = await Promise.all([
        apiJson<StudyState>('/study/state'),
        apiJson<{ paid: boolean; words: Word[] }>('/study/words'),
      ]);
      // Progress made offline (or in a sync that failed) wins over the server's
      // copy of the same fields; mastery always comes from the server.
      let next = s.profile;
      try {
        const cached = JSON.parse(localStorage.getItem(bufferKey(s.user.id)) ?? 'null');
        if (cached?.dirty && cached?.data) {
          next = { ...s.profile, ...cached.data };
          dirtyRef.current = true;
          setDirty(true);
        }
      } catch {
        // Unreadable buffer: the server copy stands.
      }
      ref.current = next;
      setProfile(next);
      setState(s);
      setWords(w.words);
      setError(false);
    } catch (e) {
      if ((e as { status?: number }).status === 401) {
        router.replace('/login');
        return;
      }
      setError(true);
    }
  }, [router]);

  useEffect(() => {
    // Data fetch on mount; state is only set after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const persist = useCallback(
    (p: Profile, isDirty: boolean) => {
      if (!state) return;
      try {
        localStorage.setItem(bufferKey(state.user.id), JSON.stringify({ data: pickLocal(p), dirty: isDirty }));
      } catch {
        // Storage full or blocked: the in-memory copy still syncs.
      }
    },
    [state]
  );

  const patch = useCallback(
    (v: Partial<LocalFields>) => {
      if (!ref.current) return;
      const p = { ...ref.current, ...v };
      ref.current = p;
      revision.current++;
      dirtyRef.current = true;
      setProfile(p);
      setDirty(true);
      persist(p, true);
    },
    [persist]
  );

  const sync = useCallback(
    async (keepalive = false) => {
      // A finishing quiz saves progress itself, in the same write as the score.
      if (!dirtyRef.current || !ref.current || syncing.current || quizRef.current) return;
      syncing.current = true;
      const p = ref.current;
      const r = revision.current;
      try {
        const res = await apiFetch('/study/progress', {
          method: 'PUT',
          body: JSON.stringify(pickLocal(p)),
          keepalive,
        });
        if (!res.ok) throw new Error(String(res.status));
        if (r === revision.current) {
          dirtyRef.current = false;
          setDirty(false);
          persist(p, false);
        }
      } catch {
        if (!keepalive) toast.error('Progress is saved on this device. Sync will retry.');
      } finally {
        syncing.current = false;
      }
    },
    [persist]
  );

  useEffect(() => {
    const t = setInterval(() => void sync(), SYNC_INTERVAL);
    const hide = () => {
      if (document.visibilityState === 'hidden') void sync(true);
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [sync]);

  const freeWords = useMemo(() => {
    if (!words || !state) return [];
    const flagged = words.filter((w) => w.isFreeTrial);
    return (flagged.length ? flagged : words).slice(0, Math.max(state.rules.trialSize, state.rules.openCards));
  }, [words, state]);

  const trialHand = useMemo(() => {
    if (!state) return [];
    const seed = state.user.id * 7919 + 17;
    return shuffle(freeWords, seed).slice(0, state.rules.trialSize);
  }, [freeWords, state]);

  if (error) {
    return (
      <FullMessage
        text="Couldn't load your deck. Check your connection and try again."
        action={
          <button className="btn btn-primary" onClick={() => void load()}>
            Retry
          </button>
        }
      />
    );
  }
  if (!state || !profile || !words) return <FullMessage text="Shuffling your deck…" />;

  const value: Ctx = {
    ...state,
    profile,
    words,
    examDate: profile.targetExamDate ?? defaultExamDate(),
    history: profile.wordHistory,
    mastered: profile.masteredWords,
    dailyLog: profile.dailyLog,
    freeWords,
    trialHand,
    dirty,
    mark: (word, status) => {
      const p = ref.current;
      if (!p) return;
      const key = todayKey();
      patch({
        wordHistory: { ...p.wordHistory, [word]: { status, updatedDate: key } },
        dailyLog: { ...p.dailyLog, [key]: (p.dailyLog[key] ?? 0) + 1 },
      });
    },
    saveLastCard: (id) => {
      if (ref.current?.lastMasterId !== id) patch({ lastMasterId: id });
    },
    setExamDate: (d) => patch({ targetExamDate: d || null }),
    setTarget: (n) => patch({ customDailyTarget: n }),
    addStudyTime: (seconds) => {
      if (ref.current) patch({ studySeconds: ref.current.studySeconds + seconds });
    },
    progress: () => (ref.current ? pickLocal(ref.current) : {}),
    applyQuiz: (r, trial) => {
      if (!ref.current) return;
      const p: Profile = {
        ...ref.current,
        masteredWords: r.mastered,
        wordHistory: r.history,
        ...(trial ? { trialQuizScore: r.score, earnedBonusMonth: r.bonus } : {}),
      };
      ref.current = p;
      setProfile(p);
      dirtyRef.current = false;
      setDirty(false);
      persist(p, false);
    },
    sync: () => sync(),
    reload: load,
    quizActive,
    setQuizActive,
    paywallOpen,
    openPaywall: () => {
      if (!state.isAdmin) setPaywallOpen(true);
    },
    closePaywall: () => setPaywallOpen(false),
  };

  return <WsContext.Provider value={value}>{children}</WsContext.Provider>;
}
