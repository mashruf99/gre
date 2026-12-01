import {
  QUIZ_FORMATS,
  cleanProgress,
  effectiveFormat,
  expectedAnswer,
  freeWords,
  getWords,
  hasPass,
  isAdmin,
  isOwner,
  profileOf,
  sameAnswer,
  todayKey,
  type History,
} from '../../../utils/study';
import { DEFAULT_WALLET_NUMBER, PLANS, WALLETS, planFor } from '../../../utils/pricing';
import { paymentSubmitted } from '../../../utils/notify';
import {
  BONUS_SCORE,
  GRACE_MS,
  MAX_QUIZ,
  OPEN_CARDS,
  SECONDS_PER_QUESTION,
  TRIAL_SECONDS,
  TRIAL_SIZE,
} from '../../../utils/study-rules';

const USER = 'plugin::users-permissions.user';
const PHONE_REGEX = /^01[3-9]\d{8}$/;
/** Rocket account numbers are the mobile number plus one check digit. */
const ROCKET_REGEX = /^01[3-9]\d{8}\d?$/;

export async function walletNumber(): Promise<string> {
  const store = strapi.store({ type: 'plugin', name: 'study', key: 'settings' });
  const settings = (await store.get()) as { walletNumber?: string } | null;
  return settings?.walletNumber || DEFAULT_WALLET_NUMBER;
}

/** Comma-separated owner emails that are made Owner on their next visit. */
function ownerEmails(): string[] {
  return String(process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Only an address the owner has proven gets Admin: a Google account, or a
 * confirmed email while verification is on. Otherwise anyone could sign up
 * first with the owner's address and be promoted.
 */
function provenEmail(user: any): boolean {
  if (user.provider === 'google') return true;
  return String(process.env.EMAIL_VERIFICATION_ENABLED) === 'true' && user.confirmed === true;
}

async function freshUser(id: number) {
  return strapi.db.query(USER).findOne({ where: { id }, populate: { role: true } });
}

export default {
  /** GET /study/state — everything the workspace needs to open. */
  async state(ctx: any) {
    let user = await freshUser(ctx.state.user.id);
    if (!user) return ctx.unauthorized();

    if (!isOwner(user) && ownerEmails().includes(String(user.email).toLowerCase()) && provenEmail(user)) {
      const owner = await strapi.db
        .query('plugin::users-permissions.role')
        .findOne({ where: { type: 'owner' } });
      if (owner) {
        await strapi.db.query(USER).update({ where: { id: user.id }, data: { role: owner.id } });
        strapi.log.info(`[study] ${user.email} is listed in ADMIN_EMAILS — promoted to Owner`);
        user = await freshUser(user.id);
      }
    }

    const words = await getWords();
    const last = await strapi.db.query('api::payment.payment').findOne({
      where: { user: user.id },
      orderBy: { id: 'desc' },
    });

    ctx.body = {
      user: { id: user.id, email: user.email, username: user.username, provider: user.provider },
      profile: profileOf(user),
      isPaid: hasPass(user),
      isAdmin: isAdmin(user),
      isOwner: isOwner(user),
      pendingPayment: last?.approval_status === 'pending',
      /** The student's latest payment, so the workspace can show its status. */
      lastPayment: last
        ? {
            status: last.approval_status,
            amount: last.amount,
            totalMonths: last.totalMonths,
            wallet: last.paymentMethod,
            transactionId: last.transactionId,
            submittedAt: last.submittedAt ?? last.createdAt,
            reviewedAt: last.reviewedAt ?? null,
            rejectionReason: last.rejectionReason ?? null,
            periodEnd: last.periodEnd ?? null,
          }
        : null,
      /** Shown beside the payment form, e.g. "WhatsApp 01XXXXXXXXX". */
      support: process.env.SUPPORT_CONTACT || null,
      totalWords: words.all.length,
      plans: PLANS,
      wallets: WALLETS,
      walletNumber: await walletNumber(),
      rules: {
        openCards: OPEN_CARDS,
        trialSize: TRIAL_SIZE,
        trialSeconds: TRIAL_SECONDS,
        secondsPerQuestion: SECONDS_PER_QUESTION,
        maxQuiz: MAX_QUIZ,
        bonusScore: BONUS_SCORE,
      },
    };
  },

  /** GET /study/words — the whole list with a pass, the free cards without. */
  async words(ctx: any) {
    const user = await freshUser(ctx.state.user.id);
    const { all } = await getWords();
    const paid = hasPass(user);
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = { paid, words: paid ? all : freeWords(all) };
  },

  /** PUT /study/progress — the locally kept study record, validated. */
  async progress(ctx: any) {
    const user = await freshUser(ctx.state.user.id);
    const result = cleanProgress(ctx.request.body ?? {}, user);
    if ('error' in result) return ctx.badRequest(result.error);
    if (Object.keys(result.data).length) {
      await strapi.db.query(USER).update({ where: { id: user.id }, data: result.data });
    }
    ctx.body = { ok: true };
  },

  /**
   * PUT /study/favorites  { word, favorite }
   *
   * Starring a word saves at once (not through the progress buffer): a
   * merge-based sync could never take a star away again.
   */
  async favorite(ctx: any) {
    const user = await freshUser(ctx.state.user.id);
    const word = String(ctx.request.body?.word ?? '').trim();
    const on = ctx.request.body?.favorite !== false;
    const { all } = await getWords();
    if (!all.some((w) => w.word === word)) return ctx.badRequest('Unknown word.');
    const current: Record<string, string> = { ...(profileOf(user).favoriteWords as Record<string, string>) };
    if (on) {
      if (Object.keys(current).length >= 5000) return ctx.badRequest('You have starred the maximum number of words.');
      current[word] = todayKey();
    } else delete current[word];
    await strapi.db.query(USER).update({ where: { id: user.id }, data: { favoriteWords: current } });
    ctx.body = { ok: true, favoriteWords: current };
  },

  /** POST /study/quiz/start — reserves the words and starts the clock. */
  async startQuiz(ctx: any) {
    const user = await freshUser(ctx.state.user.id);
    const body = ctx.request.body ?? {};
    const trial = body.trial === true;
    const ids: number[] = Array.isArray(body.ids) ? body.ids.map(Number) : [];

    if (!ids.length || ids.length > MAX_QUIZ || new Set(ids).size !== ids.length || ids.some((n) => !Number.isInteger(n))) {
      return ctx.badRequest('Invalid quiz.');
    }

    const { all, byId } = await getWords();
    if (ids.some((id) => !byId.has(id))) return ctx.badRequest('Unknown words in this quiz.');

    if (trial) {
      const free = new Set(freeWords(all).map((w) => w.masterId));
      const size = Math.min(TRIAL_SIZE, free.size);
      if (ids.length !== size || ids.some((id) => !free.has(id))) {
        return ctx.badRequest('The assessment uses the free cards only.');
      }
    } else if (!hasPass(user)) {
      return ctx.forbidden('A study pass is required for custom quizzes.');
    }

    // The server decides each question's format and scores by it, so the
    // browser cannot pick an easier answer key after the fact.
    const wanted = String(body.format ?? 'mixed');
    if (wanted !== 'mixed' && !(QUIZ_FORMATS as readonly string[]).includes(wanted)) {
      return ctx.badRequest('Unknown quiz format.');
    }
    const formats: Record<string, string> = {};
    for (const id of ids) {
      const pick = wanted === 'mixed' ? QUIZ_FORMATS[Math.floor(Math.random() * QUIZ_FORMATS.length)] : wanted;
      formats[id] = effectiveFormat(byId.get(id)!, pick);
    }

    const seconds = trial ? TRIAL_SECONDS : ids.length * SECONDS_PER_QUESTION;
    const deadline = new Date(Date.now() + seconds * 1000);

    const session = await strapi.db.query('api::quiz-session.quiz-session').create({
      data: { user: user.id, wordIds: ids, formats, trial, deadline: deadline.toISOString(), seconds, completed: false },
    });

    ctx.body = { id: session.documentId, deadline: deadline.toISOString(), seconds, formats };
  },

  /**
   * POST /study/quiz/finish — scores the answers here, never in the browser.
   *
   * A correct answer makes the word Mastered. The local progress is saved in
   * the same write so the two cannot disagree afterwards.
   */
  async finishQuiz(ctx: any) {
    const body = ctx.request.body ?? {};
    const sessionId = String(body.session ?? '');
    const answers: any[] = Array.isArray(body.answers) ? body.answers : [];

    const session = await strapi.db.query('api::quiz-session.quiz-session').findOne({
      where: { documentId: sessionId, user: ctx.state.user.id },
    });
    if (!session) return ctx.notFound('Quiz not found.');
    if (session.completed) return ctx.badRequest('This quiz was already completed.');

    const ids: number[] = (Array.isArray(session.wordIds) ? session.wordIds : []).map(Number);
    const formats: Record<string, string> =
      session.formats && typeof session.formats === 'object' ? session.formats : {};
    if (answers.length > ids.length) return ctx.badRequest('Too many answers.');

    // Claim the session first, so a double submit cannot score twice.
    const claimed = await strapi.db
      .connection('quiz_sessions')
      .where({ id: session.id, completed: false })
      .update({ completed: true });
    if (!claimed) return ctx.badRequest('This quiz was already completed.');

    const user = await freshUser(ctx.state.user.id);
    const progress = cleanProgress(body.progress ?? {}, user);
    const data: Record<string, any> = 'error' in progress ? {} : progress.data;

    const { byId } = await getWords();
    const inTime = Date.now() <= new Date(session.deadline).getTime() + GRACE_MS;
    const mastered: Record<string, string> = { ...(profileOf(user).masteredWords as Record<string, string>) };
    const history: History = { ...((data.wordHistory ?? profileOf(user).wordHistory) as History) };
    const today = todayKey();
    const seen = new Set<number>();
    let score = 0;

    for (const a of answers) {
      const id = Number(a?.id);
      if (!ids.includes(id) || seen.has(id)) continue;
      seen.add(id);
      const w = byId.get(id);
      if (!w) continue;
      const right = inTime && sameAnswer(a?.answer, expectedAnswer(w, String(formats[id] ?? '')));
      if (right) {
        score++;
        mastered[w.word] = today;
      }
      history[w.word] = { status: mastered[w.word] ? 'learned' : 'weak', updatedDate: today };
    }

    // One extra month per account, ever: once a payment has paid it out
    // (bonusUsedAt), retaking the assessment cannot earn it again.
    const bonus = !!user.earnedBonusMonth || (!user.bonusUsedAt && session.trial && score >= BONUS_SCORE);
    const best = Math.max(score, Number(user.trialQuizScore ?? 0));
    await strapi.db.query(USER).update({
      where: { id: user.id },
      data: {
        ...data,
        wordHistory: history,
        masteredWords: mastered,
        ...(session.trial ? { trialQuizScore: best, earnedBonusMonth: bonus } : {}),
      },
    });
    await strapi.db.query('api::quiz-session.quiz-session').update({ where: { id: session.id }, data: { score } });

    ctx.body = { score, total: ids.length, bonus, inTime, mastered, history };
  },

  /** POST /study/payments — a manual mobile-banking payment for a pass. */
  async submitPayment(ctx: any) {
    const user = await freshUser(ctx.state.user.id);
    const body = ctx.request.body ?? {};
    const plan = planFor(Number(body.months));
    const method = String(body.wallet ?? '').toLowerCase();
    const sender = String(body.senderNumber ?? '').trim();
    const trx = String(body.transactionId ?? '').trim().toUpperCase();

    if (!plan) return ctx.badRequest('Choose a package.');
    if (!(WALLETS as readonly string[]).includes(method)) return ctx.badRequest('Choose a wallet.');
    if (!(method === 'rocket' ? ROCKET_REGEX : PHONE_REGEX).test(sender)) {
      return ctx.badRequest(
        method === 'rocket'
          ? 'Enter the Rocket number you sent from (11 or 12 digits, starting with 01).'
          : 'Enter the 11-digit number you sent from (e.g. 01712345678).'
      );
    }
    if (!/^[A-Z0-9]{6,30}$/.test(trx)) return ctx.badRequest('Enter the transaction ID from your wallet receipt.');

    const pending = await strapi.db.query('api::payment.payment').count({
      where: { user: user.id, approval_status: 'pending' },
    });
    if (pending) return ctx.badRequest('Your earlier payment is still being verified.');

    const used = await strapi.db.query('api::payment.payment').findOne({ where: { transactionId: trx } });
    if (used) return ctx.badRequest('This transaction ID has already been submitted.');

    const bonusMonths = user.earnedBonusMonth ? 1 : 0;
    try {
      await strapi.db.query('api::payment.payment').create({
        data: {
          user: user.id,
          transactionId: trx,
          paymentMethod: method,
          senderNumber: sender,
          amount: plan.bdt,
          baseMonths: plan.months,
          bonusMonths,
          totalMonths: plan.months + bonusMonths,
          approval_status: 'pending',
          submittedAt: new Date().toISOString(),
        },
      });
    } catch (err: any) {
      // The unique index on transaction_id catches a double submit that
      // slipped past the check above.
      // (or the payment lifecycle's own duplicate check, an ApplicationError).
      if (err?.code === '23505' || err?.name === 'ApplicationError' || /unique/i.test(String(err?.message))) {
        return ctx.badRequest('This transaction ID has already been submitted.');
      }
      strapi.log.error('[study] payment create failed:', err);
      return ctx.internalServerError('Could not save your payment. Please try again.');
    }

    void paymentSubmitted({ email: user.email, amount: plan.bdt, wallet: method, transactionId: trx, totalMonths: plan.months + bonusMonths });
    ctx.body = { ok: true, totalMonths: plan.months + bonusMonths };
  },
};
