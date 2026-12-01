/**
 * Admin table: users, payment approvals, the word list and the wallet number.
 *
 * Two staff roles:
 *   Admin  payments (approve, reject, history), the user list, deleting students
 *   Owner  all of that, plus passes by hand, sign-outs, words, wallet number
 *
 * Every handler checks the role itself. The route grants already keep
 * students out; this is the second lock, so a grant added by mistake in the
 * Strapi panel does not hand the admin table to everyone.
 */
import { invalidateWords, isAdmin, isOwner } from '../../../utils/study';
import { TRIAL_SIZE } from '../../../utils/study-rules';

const USER = 'plugin::users-permissions.user';
const PAYMENT = 'api::payment.payment';
const MAX_BATCH = 500;

function guard(ctx: any): boolean {
  if (isAdmin(ctx.state.user)) return true;
  ctx.status = 403;
  ctx.body = { error: 'Admins only.' };
  return false;
}

function ownerGuard(ctx: any): boolean {
  if (isOwner(ctx.state.user)) return true;
  ctx.status = 403;
  ctx.body = { error: 'Only the owner can do this.' };
  return false;
}

/** Shown on the payment as who approved or rejected it. */
const reviewer = (ctx: any) => `${ctx.state.user.email} (website)`;

function addMonths(from: Date, months: number): Date {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

const text = (v: unknown): string | null => {
  if (Array.isArray(v)) v = v.join(', ');
  const s = String(v ?? '').trim();
  return s ? s : null;
};

/** Accepts the field names a word list is likely to arrive with. */
function normaliseWord(raw: any, index: number, markFree: boolean) {
  const masterId = Number(raw?.masterId ?? raw?.master_id ?? raw?.id ?? index + 1);
  const word = String(raw?.word ?? '').trim().toUpperCase();
  return {
    masterId,
    word,
    pos: text(raw?.pos ?? raw?.partOfSpeech ?? raw?.part_of_speech),
    meaningBn: text(raw?.meaningBn ?? raw?.meaning_bn ?? raw?.bangla ?? raw?.bn),
    meaningEn: text(raw?.meaningEn ?? raw?.meaning_en ?? raw?.meaning ?? raw?.definition),
    syn: text(raw?.syn ?? raw?.synonyms ?? raw?.synonym),
    ant: text(raw?.ant ?? raw?.antonyms ?? raw?.antonym),
    sentence: text(raw?.sentence ?? raw?.example),
    isFreeTrial: markFree ? masterId <= TRIAL_SIZE : raw?.isFreeTrial === true || raw?.is_free_trial === true,
  };
}

export default {
  /** GET /study/admin/users */
  async users(ctx: any) {
    if (!guard(ctx)) return;
    const rows: any[] = await strapi.db.query(USER).findMany({
      select: [
        'id',
        'email',
        'username',
        'createdAt',
        'accessExpiresAt',
        'blocked',
        'masteredWords',
        'wordHistory',
        'studySeconds',
        'trialQuizScore',
        'earnedBonusMonth',
        'provider',
      ],
      populate: { role: { select: ['name', 'type'] } },
      orderBy: { createdAt: 'desc' },
    });

    ctx.body = {
      users: rows.map((u) => ({
        id: u.id,
        email: u.email,
        username: u.username,
        createdAt: u.createdAt,
        role: u.role?.name ?? null,
        roleType: u.role?.type ?? null,
        accessExpiresAt: u.accessExpiresAt ?? null,
        blocked: !!u.blocked,
        provider: u.provider,
        mastered: u.masteredWords ? Object.keys(u.masteredWords).length : 0,
        seen: u.wordHistory ? Object.keys(u.wordHistory).length : 0,
        studySeconds: u.studySeconds ?? 0,
        trialQuizScore: u.trialQuizScore ?? null,
        earnedBonusMonth: !!u.earnedBonusMonth,
      })),
    };
  },

  /** POST /study/admin/users/:id/extend  { months } */
  async extend(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const months = Math.min(12, Math.max(1, Number(ctx.request.body?.months ?? 1) || 1));
    const user = await strapi.db.query(USER).findOne({ where: { id: Number(ctx.params.id) } });
    if (!user) return ctx.notFound('User not found.');
    const now = new Date();
    const current = user.accessExpiresAt ? new Date(user.accessExpiresAt) : null;
    const from = current && current > now ? current : now;
    const accessExpiresAt = addMonths(from, months).toISOString();
    await strapi.db.query(USER).update({ where: { id: user.id }, data: { accessExpiresAt } });
    ctx.body = { ok: true, accessExpiresAt };
  },

  /** POST /study/admin/users/:id/revoke — ends the pass now. */
  async revoke(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const id = Number(ctx.params.id);
    if (id === ctx.state.user.id) return ctx.badRequest('You cannot revoke your own access.');
    await strapi.db.query(USER).update({ where: { id }, data: { accessExpiresAt: new Date().toISOString() } });
    ctx.body = { ok: true };
  },

  /** POST /study/admin/users/:id/sign-out — signs the account out everywhere. */
  async signOut(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const count = await strapi.db
      .connection('strapi_sessions')
      .where({ user_id: String(Number(ctx.params.id)), origin: 'users-permissions', status: 'active' })
      .update({ status: 'revoked' });
    ctx.body = { ok: true, revoked: count };
  },

  /**
   * DELETE /study/admin/users/:id — deletes a student account.
   *
   * Their payments stay (with no user) so the payment history and sales add
   * up. An Admin can delete students only; the Owner can also delete Admins.
   * Nobody deletes an Owner or themselves here.
   */
  async deleteUser(ctx: any) {
    if (!guard(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id) || id < 1) return ctx.badRequest('Invalid user.');
    if (id === ctx.state.user.id) return ctx.badRequest('You cannot delete your own account here.');

    const target = await strapi.db.query(USER).findOne({ where: { id }, populate: { role: true } });
    if (!target) return ctx.notFound('User not found.');
    if (isOwner(target)) return ctx.forbidden('The owner account cannot be deleted here.');
    if (isAdmin(target) && !isOwner(ctx.state.user)) return ctx.forbidden('Only the owner can delete an admin.');

    await strapi.db.connection('strapi_sessions').where({ user_id: String(id), origin: 'users-permissions' }).del();
    await strapi.db.query('api::quiz-session.quiz-session').deleteMany({ where: { user: id } });
    await strapi.db.query(USER).delete({ where: { id } });
    strapi.log.info(`[admin] ${ctx.state.user.email} deleted user #${id} (${target.email})`);
    ctx.body = { ok: true };
  },

  /** GET /study/admin/payments */
  async payments(ctx: any) {
    if (!guard(ctx)) return;
    const rows: any[] = await strapi.db.query(PAYMENT).findMany({
      populate: { user: { select: ['id', 'email'] } },
      orderBy: { createdAt: 'desc' },
    });
    ctx.body = {
      payments: rows.map((p) => ({
        id: p.documentId,
        email: p.user?.email ?? '(deleted user)',
        amount: p.amount,
        baseMonths: p.baseMonths ?? 1,
        bonusMonths: p.bonusMonths ?? 0,
        totalMonths: p.totalMonths ?? 1,
        wallet: p.paymentMethod,
        senderNumber: p.senderNumber,
        transactionId: p.transactionId,
        status: p.approval_status,
        rejectionReason: p.rejectionReason ?? null,
        reviewedBy: p.reviewedBy ?? null,
        reviewedAt: p.reviewedAt ?? null,
        createdAt: p.submittedAt ?? p.createdAt,
      })),
    };
  },

  /** POST /study/admin/payments/:id/approve */
  async approve(ctx: any) {
    if (!guard(ctx)) return;
    try {
      const payment = await strapi
        .service('api::payment.approval')
        .approvePayment(strapi, ctx.params.id, ctx.state.user.id, reviewer(ctx));
      ctx.body = { ok: true, periodEnd: payment?.periodEnd ?? null };
    } catch (err: any) {
      ctx.status = err.status ?? 400;
      ctx.body = { error: err.message ?? 'Could not approve this payment.' };
    }
  },

  /** POST /study/admin/payments/:id/reject  { reason } */
  async reject(ctx: any) {
    if (!guard(ctx)) return;
    const reason = String(ctx.request.body?.reason ?? '').trim() || 'Payment could not be verified.';
    try {
      await strapi
        .service('api::payment.approval')
        .rejectPayment(strapi, ctx.params.id, ctx.state.user.id, reason, reviewer(ctx));
      ctx.body = { ok: true };
    } catch (err: any) {
      ctx.status = err.status ?? 400;
      ctx.body = { error: err.message ?? 'Could not reject this payment.' };
    }
  },

  /** POST /study/admin/words  { words: [...], markFree } — upsert by card number. */
  async importWords(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const list = ctx.request.body?.words;
    const markFree = ctx.request.body?.markFree === true;
    if (!Array.isArray(list) || !list.length) return ctx.badRequest('Send a non-empty "words" array.');
    if (list.length > MAX_BATCH) return ctx.badRequest(`At most ${MAX_BATCH} words per batch.`);

    const rows = list.map((w: any, i: number) => normaliseWord(w, i, markFree));
    const errors: string[] = [];
    let created = 0;
    let updated = 0;

    for (const row of rows) {
      if (!Number.isInteger(row.masterId) || row.masterId < 1) {
        errors.push(`${row.word || '(no word)'}: invalid card number`);
        continue;
      }
      if (!row.word) {
        errors.push(`#${row.masterId}: missing word`);
        continue;
      }
      try {
        const existing = await strapi.db.query('api::word.word').findOne({ where: { masterId: row.masterId } });
        const clash = await strapi.db.query('api::word.word').findOne({ where: { word: row.word } });
        if (clash && clash.masterId !== row.masterId) {
          errors.push(`${row.word}: already card #${clash.masterId}`);
          continue;
        }
        if (existing) {
          await strapi.db.query('api::word.word').update({ where: { id: existing.id }, data: row });
          updated++;
        } else {
          await strapi.db.query('api::word.word').create({ data: row });
          created++;
        }
      } catch (err: any) {
        errors.push(`${row.word}: ${err?.message ?? 'save failed'}`);
      }
    }

    invalidateWords();
    ctx.body = { created, updated, errors };
  },

  /** DELETE /study/admin/words/:masterId */
  async deleteWord(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const masterId = Number(ctx.params.masterId);
    const n = await strapi.db.query('api::word.word').deleteMany({ where: { masterId } });
    invalidateWords();
    ctx.body = { ok: true, deleted: n?.count ?? 0 };
  },

  /** PUT /study/admin/settings  { walletNumber } */
  async settings(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const walletNumber = String(ctx.request.body?.walletNumber ?? '').trim();
    if (!/^01[3-9]\d{8}$/.test(walletNumber)) return ctx.badRequest('Enter an 11-digit mobile number.');
    const store = strapi.store({ type: 'plugin', name: 'study', key: 'settings' });
    const current = ((await store.get()) as Record<string, unknown> | null) ?? {};
    await store.set({ value: { ...current, walletNumber } });
    ctx.body = { ok: true, walletNumber };
  },
};
