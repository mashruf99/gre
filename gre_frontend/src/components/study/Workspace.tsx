'use client';

import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { apiFetch, apiJson } from '@/lib/api';
import {
  defaultExamDate,
  mergeDailyLog,
  mergeHistory,
  shuffle,
  todayKey,
  type History,
  type Word,
  type WordStatus,
} from '@/lib/words';

export type LastPayment = {
  status: 'pending' | 'approved' | 'rejected';
  amount: number;
  totalMonths: number;
  wallet: string;
  transactionId: string;
  submittedAt: string;
  reviewedAt: string | null;
  rejectionReason: string | null;
  periodEnd: string | null;
};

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
  /** Starred words (word → day starred). Saved on the server straight away. */
  favoriteWords: Record<string, string>;
};

type StudyState = {
  user: { id: number; email: string; username: string; provider?: string };
  profile: Profile;
  isPaid: boolean;
  /** Any staff account (Admin or Owner). */
  isAdmin: boolean;
  /** Owner only: words, wallet number, passes by hand, sales. */
  isOwner: boolean;
  pendingPayment: boolean;
  lastPayment: LastPayment | null;
  support: string | null;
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
  /** "I don't know": counts as a card studied today but leaves the word Unseen. */
  skip: () => void;
  saveLastCard: (id: number) => void;
  setExamDate: (d: string) => void;
  setTarget: (n: number | null) => void;
  addStudyTime: (seconds: number) => void;
  progress: () => Partial<LocalFields>;
  applyQuiz: (r: QuizResult, trial: boolean) => void;
  sync: () => Promise<void>;
  /** Call on a 401: keeps the local buffer and sends the student to sign in. */
  sessionEnded: () => void;
  favorites: Record<string, string>;
  toggleFavorite: (word: string) => Promise<void>;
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

/**
 * What changed since `base` (the copy the server last confirmed). The server
 * merges a sync into what it holds, so only the changed words and days need to
 * travel: the payload stays small however long the history grows, and a stale
 * device can no longer overwrite newer progress made elsewhere.
 */
function delta(p: LocalFields, base: LocalFields | null): Partial<LocalFields> {
  if (!base) return p;
  const wordHistory: History = {};
  for (const [k, e] of Object.entries(p.wordHistory)) {
    const b = base.wordHistory[k];
    if (!b || b.status !== e.status || b.updatedDate !== e.updatedDate) wordHistory[k] = e;
  }
  const dailyLog: Record<string, number> = {};
  for (const [k, n] of Object.entries(p.dailyLog)) if (base.dailyLog[k] !== n) dailyLog[k] = n;
  return {
    wordHistory,
    dailyLog,
    lastMasterId: p.lastMasterId,
    targetExamDate: p.targetExamDate,
    customDailyTarget: p.customDailyTarget,
    studySeconds: p.studySeconds,
  };
}

/** keepalive requests may carry at most 64KB. */
const KEEPALIVE_LIMIT = 60_000;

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
  /** The server's copy of the local fields, as of the last successful sync. */
  const baseRef = useRef<LocalFields | null>(null);
  /** One failure toast until the next success, not one every two minutes. */
  const warned = useRef(false);
  const ended = useRef(false);
  const sessionEndedRef = useRef<() => void>(() => {});
  useEffect(() => {
    quizRef.current = quizActive;
  }, [quizActive]);

  const load = useCallback(async () => {
    try {
      const [s, w] = await Promise.all([
        apiJson<StudyState>('/study/state'),
        apiJson<{ paid: boolean; words: Word[] }>('/study/words'),
      ]);
      // Progress made offline (or in a sync that failed) is merged into the
      // server's copy, word by word; mastery always comes from the server.
      let next = s.profile;
      baseRef.current = pickLocal(s.profile);
      try {
        const cached = JSON.parse(localStorage.getItem(bufferKey(s.user.id)) ?? 'null');
        if (cached?.dirty && cached?.data) {
          const c = cached.data as Partial<LocalFields>;
          next = {
            ...s.profile,
            ...c,
            wordHistory: mergeHistory(s.profile.wordHistory, c.wordHistory ?? {}),
            dailyLog: mergeDailyLog(s.profile.dailyLog, c.dailyLog ?? {}),
            studySeconds: Math.max(s.profile.studySeconds, Number(c.studySeconds ?? 0) || 0),
          };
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
        sessionEndedRef.current();
        return;
      }
      setError(true);
    }
  }, []);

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

  /**
   * The session is gone (expired, signed out elsewhere, or ended by an admin).
   * Unsynced progress stays in this browser's buffer and is merged in after
   * the next sign-in.
   */
  const sessionEnded = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    toast.error('Your session has ended. Please sign in again; your progress is kept on this device.');
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    router.replace(`/login?next=${next}`);
  }, [router]);
  useEffect(() => {
    sessionEndedRef.current = sessionEnded;
  }, [sessionEnded]);

  const sync = useCallback(
    async (keepalive = false) => {
      // A finishing quiz saves progress itself, in the same write as the score.
      if (!dirtyRef.current || !ref.current || syncing.current || quizRef.current || ended.current) return;
      syncing.current = true;
      const p = ref.current;
      const local = pickLocal(p);
      const r = revision.current;
      try {
        let body = delta(local, baseRef.current);
        const send = (b: Partial<LocalFields>) => {
          const json = JSON.stringify(b);
          return apiFetch('/study/progress', { method: 'PUT', body: json, keepalive: keepalive && json.length < KEEPALIVE_LIMIT });
        };
        let res = await send(body);
        if (res.status === 400) {
          // A setting the server will not take (an older client's bad value)
          // must not hold back the study record: drop the settings and retry.
          const rest = { ...body };
          delete rest.targetExamDate;
          delete rest.customDailyTarget;
          body = rest;
          res = await send(body);
        }
        if (res.status === 401) {
          sessionEnded();
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        baseRef.current = local;
        warned.current = false;
        if (r === revision.current) {
          dirtyRef.current = false;
          setDirty(false);
          persist(p, false);
        }
      } catch {
        if (!keepalive && !warned.current) {
          warned.current = true;
          toast.error('Progress is saved on this device. Sync will retry.');
        }
      } finally {
        syncing.current = false;
      }
    },
    [persist, sessionEnded]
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
  if (!state || !profile || !words) return <FullMessage text="Loading your words…" />;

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
    skip: () => {
      const p = ref.current;
      if (!p) return;
      const key = todayKey();
      patch({ dailyLog: { ...p.dailyLog, [key]: (p.dailyLog[key] ?? 0) + 1 } });
    },
    saveLastCard: (id) => {
      if (ref.current?.lastMasterId !== id) patch({ lastMasterId: id });
    },
    setExamDate: (d) => patch({ targetExamDate: d || null }),
    setTarget: (n) => patch({ customDailyTarget: n }),
    addStudyTime: (seconds) => {
      if (ref.current) patch({ studySeconds: ref.current.studySeconds + seconds });
    },
    progress: () => (ref.current ? delta(pickLocal(ref.current), baseRef.current) : {}),
    applyQuiz: (r, trial) => {
      if (!ref.current) return;
      const p: Profile = {
        ...ref.current,
        masteredWords: r.mastered,
        wordHistory: r.history,
        ...(trial ? { trialQuizScore: r.score, earnedBonusMonth: r.bonus } : {}),
      };
      ref.current = p;
      baseRef.current = pickLocal(p);
      setProfile(p);
      dirtyRef.current = false;
      setDirty(false);
      persist(p, false);
    },
    sessionEnded,
    favorites: profile.favoriteWords ?? {},
    toggleFavorite: async (word) => {
      const p = ref.current;
      if (!p) return;
      const before = p.favoriteWords ?? {};
      const on = !before[word];
      // Show the star at once; undo it if the server says no.
      const next = { ...before };
      if (on) next[word] = todayKey();
      else delete next[word];
      ref.current = { ...p, favoriteWords: next };
      setProfile(ref.current);
      try {
        const r = await apiJson<{ favoriteWords: Record<string, string> }>('/study/favorites', {
          method: 'PUT',
          body: JSON.stringify({ word, favorite: on }),
        });
        if (ref.current) {
          ref.current = { ...ref.current, favoriteWords: r.favoriteWords };
          setProfile(ref.current);
        }
      } catch (err) {
        if (ref.current) {
          ref.current = { ...ref.current, favoriteWords: before };
          setProfile(ref.current);
        }
        if ((err as { status?: number }).status === 401) sessionEnded();
        else toast.error('Could not save your favourite. Please try again.');
      }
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
