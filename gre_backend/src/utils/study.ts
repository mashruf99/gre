/**
 * Study rules that must hold whatever the browser sends.
 *
 * The browser keeps progress locally and syncs it, so most of what it saves is
 * taken as given (it is the student's own record). Three things are not:
 *   - which words an account may read (free cards vs. a paid pass),
 *   - mastery, which only a timed quiz scored here can grant,
 *   - the pass itself, which only an approved payment or an admin can extend.
 */
import { OPEN_CARDS, TRIAL_SIZE } from './study-rules';

export type WordRow = {
  masterId: number;
  word: string;
  pos: string | null;
  meaningBn: string | null;
  meaningEn: string | null;
  syn: string | null;
  ant: string | null;
  sentence: string | null;
  isFreeTrial: boolean;
};

const WORD_FIELDS = [
  'id',
  'masterId',
  'word',
  'pos',
  'meaningBn',
  'meaningEn',
  'syn',
  'ant',
  'sentence',
  'isFreeTrial',
];

/**
 * The word list is the same for everybody, so it is read once and shared.
 * Admin imports call `invalidateWords()`; the TTL covers edits made in the
 * Strapi admin panel.
 */
const TTL_MS = 5 * 60 * 1000;
type WordCache = { at: number; all: WordRow[]; byId: Map<number, WordRow> };
let cache: WordCache | null = null;
let inflight: Promise<WordCache> | null = null;

async function loadWords(): Promise<WordCache> {
  const rows: any[] = await strapi.db.query('api::word.word').findMany({
    select: WORD_FIELDS,
    orderBy: { masterId: 'asc' },
  });
  const all: WordRow[] = rows.map((r) => ({
    masterId: Number(r.masterId),
    word: r.word,
    pos: r.pos ?? null,
    meaningBn: r.meaningBn ?? null,
    meaningEn: r.meaningEn ?? null,
    syn: r.syn ?? null,
    ant: r.ant ?? null,
    sentence: r.sentence ?? null,
    isFreeTrial: !!r.isFreeTrial,
  }));
  return { at: Date.now(), all, byId: new Map(all.map((w) => [w.masterId, w])) };
}

export async function getWords(): Promise<WordCache> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache;
  if (inflight) return inflight;
  inflight = loadWords()
    .then((c) => {
      cache = c;
      return c;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function invalidateWords() {
  cache = null;
}

/** The free cards: the trial-flagged words, falling back to the first cards. */
export function freeWords(all: WordRow[]): WordRow[] {
  const flagged = all.filter((w) => w.isFreeTrial);
  return (flagged.length ? flagged : all).slice(0, Math.max(TRIAL_SIZE, OPEN_CARDS));
}

/**
 * Staff roles on the website, by role type so renaming a role in the Strapi
 * panel changes nothing:
 *   owner  everything: users, payments, words, wallet number, sales
 *   admin  payments (approve, reject, history) and deleting student accounts
 */
export function isOwner(user: any): boolean {
  return user?.role?.type === 'owner';
}

/** Any staff account (Admin or Owner). Staff study for free and never see the paywall. */
export function isAdmin(user: any): boolean {
  return user?.role?.type === 'admin' || isOwner(user);
}

export function hasPass(user: any): boolean {
  if (isAdmin(user)) return true;
  return !!user?.accessExpiresAt && new Date(user.accessExpiresAt).getTime() > Date.now();
}

/** First entry of a comma/semicolon list, the way the quiz builds its answer. */
export function firstOf(list: string | null | undefined): string {
  return (
    String(list ?? '')
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean)[0] ?? ''
  );
}

export const QUIZ_FORMATS = ['definition', 'blank', 'synonym', 'antonym', 'bangla'] as const;
export type QuizFormat = (typeof QUIZ_FORMATS)[number];

/** Same rule as the browser's `blankSentence`: the word's stem must appear in the sentence. */
function hasBlank(w: WordRow): boolean {
  if (!w.sentence) return false;
  const lw = w.word.toLowerCase();
  const stemLen = Math.max(3, Math.min(lw.length, lw.length > 5 ? lw.length - 2 : lw.length - 1));
  const stem = lw.slice(0, stemLen).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${stem}[a-z]*`, 'i').test(w.sentence);
}

/**
 * The format a question is actually asked in. A word with no data for the
 * requested format (no sentence, no synonyms…) is asked as a definition
 * match — the browser builds the question the same way.
 */
export function effectiveFormat(w: WordRow, wanted: string): QuizFormat {
  if (wanted === 'blank' && hasBlank(w)) return 'blank';
  if (wanted === 'synonym' && firstOf(w.syn)) return 'synonym';
  if (wanted === 'antonym' && firstOf(w.ant)) return 'antonym';
  if (wanted === 'bangla' && w.meaningBn) return 'bangla';
  return 'definition';
}

/** What a correct answer looks like for each quiz format. */
export function expectedAnswer(w: WordRow, format: string): string | null {
  switch (format) {
    case 'definition':
      return w.meaningEn;
    case 'blank':
    case 'bangla':
      return w.word;
    case 'synonym':
      return firstOf(w.syn) || null;
    case 'antonym':
      return firstOf(w.ant) || null;
    default:
      return null;
  }
}

const norm = (s: unknown) => String(s ?? '').trim().toLowerCase();
export const sameAnswer = (a: unknown, b: unknown) => norm(a) !== '' && norm(a) === norm(b);

// ─── Progress validation ────────────────────────────────────────────────────

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const INT_MAX = 2147483647; // Postgres integer columns

/** A real calendar date between 2000 and 2100, as YYYY-MM-DD. */
function realDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  const y = Number(s.slice(0, 4));
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && y >= 2000 && y <= 2100;
}

/**
 * Two devices (or two tabs) each hold part of the record. A sync merges what
 * it brings into what is stored instead of replacing it: per word, the later
 * update wins (the incoming one on a tie); per day, the larger count.
 */
export function mergeHistory(stored: unknown, incoming: History): History {
  const out: History = { ...(plainObject(stored) ? (stored as History) : {}) };
  for (const [k, e] of Object.entries(incoming)) {
    const prev = out[k];
    if (!prev || typeof prev.updatedDate !== 'string' || e.updatedDate >= prev.updatedDate) out[k] = e;
  }
  return out;
}

export function mergeDailyLog(stored: unknown, incoming: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = { ...(plainObject(stored) ? (stored as Record<string, number>) : {}) };
  for (const [k, n] of Object.entries(incoming)) out[k] = Math.max(n, Number(out[k] ?? 0) || 0);
  return out;
}
const MAX_HISTORY = 20000;
const MAX_LOG_DAYS = 4000;

export type History = Record<string, { status: 'learned' | 'weak'; updatedDate: string }>;

function plainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

export function cleanHistory(v: unknown): History | null {
  if (!plainObject(v)) return null;
  const keys = Object.keys(v);
  if (keys.length > MAX_HISTORY) return null;
  const out: History = {};
  for (const k of keys) {
    const e = v[k];
    if (k.length > 80 || !plainObject(e)) return null;
    if (e.status !== 'learned' && e.status !== 'weak') return null;
    if (typeof e.updatedDate !== 'string' || !DATE_RE.test(e.updatedDate)) return null;
    out[k] = { status: e.status, updatedDate: e.updatedDate };
  }
  return out;
}

export function cleanDailyLog(v: unknown): Record<string, number> | null {
  if (!plainObject(v)) return null;
  const keys = Object.keys(v);
  if (keys.length > MAX_LOG_DAYS) return null;
  const out: Record<string, number> = {};
  for (const k of keys) {
    const n = v[k];
    if (!DATE_RE.test(k) || typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 100000) {
      return null;
    }
    out[k] = n;
  }
  return out;
}

/**
 * The fields a student may write about themselves, validated. Anything not
 * listed (the pass, mastery, the trial score) is ignored, not rejected, so an
 * older client sending extra keys still syncs.
 */
export function cleanProgress(body: any, current: any): { data: Record<string, unknown> } | { error: string } {
  const data: Record<string, unknown> = {};

  if ('wordHistory' in body) {
    const h = cleanHistory(body.wordHistory);
    if (!h) return { error: 'Invalid word history.' };
    data.wordHistory = mergeHistory(current?.wordHistory, h);
  }
  if ('dailyLog' in body) {
    const l = cleanDailyLog(body.dailyLog);
    if (!l) return { error: 'Invalid daily log.' };
    data.dailyLog = mergeDailyLog(current?.dailyLog, l);
  }
  if ('lastMasterId' in body) {
    const n = Number(body.lastMasterId);
    if (!Number.isInteger(n) || n < 0 || n > 1_000_000) return { error: 'Invalid card number.' };
    data.lastMasterId = n;
  }
  if ('targetExamDate' in body) {
    const d = body.targetExamDate;
    if (d !== null && (typeof d !== 'string' || !realDate(d))) return { error: 'Invalid exam date.' };
    data.targetExamDate = d;
  }
  if ('customDailyTarget' in body) {
    const n = body.customDailyTarget;
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 5000)) return { error: 'Invalid daily target.' };
    data.customDailyTarget = n;
  }
  if ('studySeconds' in body) {
    const n = Number(body.studySeconds);
    if (!Number.isInteger(n) || n < 0) return { error: 'Invalid study time.' };
    // Only ever grows, so a stale tab cannot wind it back.
    data.studySeconds = Math.min(INT_MAX, Math.max(n, Number(current?.studySeconds ?? 0)));
  }

  return { data };
}

/** The student's own record, as the workspace reads it. */
export function profileOf(user: any) {
  return {
    wordHistory: plainObject(user.wordHistory) ? user.wordHistory : {},
    masteredWords: plainObject(user.masteredWords) ? user.masteredWords : {},
    dailyLog: plainObject(user.dailyLog) ? user.dailyLog : {},
    lastMasterId: user.lastMasterId ?? 1,
    targetExamDate: user.targetExamDate ?? null,
    customDailyTarget: user.customDailyTarget ?? null,
    studySeconds: user.studySeconds ?? 0,
    trialQuizScore: user.trialQuizScore ?? null,
    earnedBonusMonth: !!user.earnedBonusMonth,
    favoriteWords: plainObject(user.favoriteWords) ? user.favoriteWords : {},
    accessExpiresAt: user.accessExpiresAt ?? null,
  };
}

export function todayKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}
