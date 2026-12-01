export type Word = {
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

export type WordStatus = 'learned' | 'weak';
export type History = Record<string, { status: WordStatus; updatedDate: string }>;
export type Pile = 'all' | 'unlearned' | 'weak' | 'learned';

export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export function todayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Ninety days out, for an account that has not set its exam date yet. */
export function defaultExamDate(now = new Date()) {
  const d = new Date(now);
  d.setDate(d.getDate() + 90);
  return todayKey(d);
}

export function daysUntil(dateStr: string, now = new Date()) {
  const target = new Date(dateStr + 'T23:59:59');
  return Math.max(1, Math.ceil((target.getTime() - now.getTime()) / 86400000));
}

/** Cards per day needed to clear all unlearned words before the exam. */
export function dailyTarget(unlearned: number, examDate: string, now = new Date()) {
  if (unlearned <= 0) return 0;
  return Math.ceil(unlearned / daysUntil(examDate, now));
}

/** Consecutive days with at least one card studied, ending today or yesterday. */
export function streakOf(log: Record<string, number>, now = new Date()) {
  let streak = 0;
  const d = new Date(now);
  if (!log[todayKey(d)]) d.setDate(d.getDate() - 1);
  while (log[todayKey(d)]) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

export function shuffle<T>(arr: T[], seed?: number): T[] {
  const a = arr.slice();
  let s = seed ?? Math.floor(Math.random() * 2 ** 31);
  const rand = () => {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    return s / 2 ** 31;
  };
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor((seed === undefined ? Math.random() : rand()) * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export const listOf = (list: string | null) =>
  (list ?? '')
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);

export const firstOf = (list: string | null) => listOf(list)[0] ?? '';

export function inPile(w: Word, pile: Pile, history: History, mastered: Record<string, string>) {
  if (pile === 'all') return true;
  if (pile === 'learned') return !!mastered[w.word];
  if (pile === 'weak') return history[w.word]?.status === 'weak';
  return !mastered[w.word];
}

/** Replace the target word (by stem) inside the sentence with a blank. Returns null if not found. */
export function blankSentence(sentence: string, word: string): string | null {
  const w = word.toLowerCase();
  const stemLen = Math.max(3, Math.min(w.length, w.length > 5 ? w.length - 2 : w.length - 1));
  const stem = w.slice(0, stemLen).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b${stem}[a-z]*`, 'i');
  if (!re.test(sentence)) return null;
  return sentence.replace(re, '_______');
}

export type QuizFormat = 'definition' | 'blank' | 'synonym' | 'antonym' | 'bangla';
export const QUIZ_MODES: QuizFormat[] = ['definition', 'blank', 'synonym', 'antonym', 'bangla'];
export const FORMATS: { id: QuizFormat | 'mixed'; label: string }[] = [
  { id: 'definition', label: 'Definition Match' },
  { id: 'blank', label: 'Fill in the Blank' },
  { id: 'synonym', label: 'Closest Synonym' },
  { id: 'antonym', label: 'Opposite / Antonym' },
  { id: 'bangla', label: 'Bangla to English' },
  { id: 'mixed', label: 'Mixed Exam Hand' },
];

export type Question = {
  word: Word;
  format: QuizFormat;
  prompt: string;
  sub: string;
  options: string[];
  answer: string;
};

function pick(options: string[], answer: string, n = 3) {
  const uniq = Array.from(new Set(options.filter((o) => o && o.toLowerCase() !== answer.toLowerCase())));
  return shuffle(uniq).slice(0, n);
}

/**
 * Builds one question. A format the word has no data for (no sentence, no
 * synonyms…) falls back to a definition match, and says so in `format`,
 * because the server scores by the format it is told.
 */
export function buildQuestion(word: Word, format: QuizFormat, pool: Word[]): Question {
  const others = pool.filter((w) => w.masterId !== word.masterId);
  const mk = (prompt: string, sub: string, answer: string, distract: string[], f = format): Question => ({
    word,
    format: f,
    prompt,
    sub,
    answer,
    options: shuffle([answer, ...pick(distract, answer)]),
  });

  if (format === 'blank' && word.sentence) {
    const s = blankSentence(word.sentence, word.word);
    if (s) {
      const samePos = others.filter((o) => o.pos === word.pos);
      const src = samePos.length >= 3 ? samePos : others;
      return mk(s, 'Fill in the blank', word.word, src.map((o) => o.word));
    }
  }
  if (format === 'synonym' && firstOf(word.syn)) {
    return mk(word.word, 'Closest synonym', firstOf(word.syn), others.map((o) => firstOf(o.syn)));
  }
  if (format === 'antonym' && firstOf(word.ant)) {
    const trap = firstOf(word.syn);
    const answer = firstOf(word.ant);
    const rest = pick(others.map((o) => firstOf(o.ant)), answer, trap ? 2 : 3);
    return {
      word,
      format,
      prompt: word.word,
      sub: 'Opposite / antonym',
      answer,
      options: shuffle([answer, ...(trap && trap.toLowerCase() !== answer.toLowerCase() ? [trap] : []), ...rest]),
    };
  }
  if (format === 'bangla' && word.meaningBn) {
    return mk(word.meaningBn, 'Pick the English word', word.word, others.map((o) => o.word));
  }
  return mk(
    word.word,
    'Pick the correct definition',
    word.meaningEn ?? '',
    others.map((o) => o.meaningEn ?? ''),
    'definition'
  );
}

/** Four English meanings for the deck's honesty check. */
export function meaningOptions(card: Word, pool: Word[]) {
  const answer = card.meaningEn ?? '';
  const others = pool.filter((w) => w.masterId !== card.masterId && w.meaningEn).map((w) => w.meaningEn ?? '');
  return shuffle([answer, ...pick(others, answer)]);
}

/** Per word, the later update wins (the second argument on a tie). Same rule as the server. */
export function mergeHistory(a: History, b: History): History {
  const out: History = { ...a };
  for (const [k, e] of Object.entries(b)) {
    const prev = out[k];
    if (!prev || e.updatedDate >= prev.updatedDate) out[k] = e;
  }
  return out;
}

/** Per day, the larger count. */
export function mergeDailyLog(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out = { ...a };
  for (const [k, n] of Object.entries(b)) out[k] = Math.max(n, out[k] ?? 0);
  return out;
}
