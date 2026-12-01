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
import { PLANS, planFor } from '../../../utils/pricing';
import { audit } from '../../../utils/audit';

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
const actor = (ctx: any) => String(ctx.state.user.email);

const PAGE_SIZE = 50;
/** ?page= (1-based) and ?q= from the query string, bounded. */
function paging(ctx: any) {
  const page = Math.max(1, Math.min(100000, Number(ctx.query?.page) || 1));
  const q = String(ctx.query?.q ?? '').trim().slice(0, 100);
  return { page, q, offset: (page - 1) * PAGE_SIZE };
}
const pageCount = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE));
const validId = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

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
  return normaliseFields(raw, masterId, markFree);
}

function normaliseFields(raw: any, masterId: number, markFree: boolean) {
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

const knexSessions = () => strapi.db.connection('strapi_sessions');

export default {
  /**
   * GET /study/admin/users?q=&page=&filter=all|paid|free|staff|blocked
   *
   * One page at a time. Word counts are computed in SQL, so a page never
   * loads anyone's whole study history.
   */
  async users(ctx: any) {
    if (!guard(ctx)) return;
    const { page, q, offset } = paging(ctx);
    const filter = String(ctx.query?.filter ?? 'all');
    const knex = strapi.db.connection;
    const now = new Date().toISOString();

    const base = () => {
      const b = knex('up_users as u')
        .leftJoin('up_users_role_lnk as l', 'l.user_id', 'u.id')
        .leftJoin('up_roles as r', 'r.id', 'l.role_id');
      if (q) b.where((w: any) => w.whereILike('u.email', `%${q}%`).orWhereILike('u.username', `%${q}%`));
      if (filter === 'staff') b.whereIn('r.type', ['admin', 'owner']);
      if (filter === 'blocked') b.where('u.blocked', true);
      if (filter === 'paid') b.where('u.access_expires_at', '>', now).whereNotIn('r.type', ['admin', 'owner']);
      if (filter === 'free')
        b.where((w: any) => w.whereNull('u.access_expires_at').orWhere('u.access_expires_at', '<=', now)).whereNotIn('r.type', ['admin', 'owner']);
      return b;
    };

    const [{ count }] = await base().count({ count: 'u.id' });
    const rows: any[] = await base()
      .select(
        'u.id',
        'u.email',
        'u.username',
        'u.created_at',
        'u.access_expires_at',
        'u.blocked',
        'u.provider',
        'u.study_seconds',
        'u.trial_quiz_score',
        'u.earned_bonus_month',
        'r.name as role_name',
        'r.type as role_type',
        knex.raw("(select count(*) from jsonb_object_keys(coalesce(u.mastered_words, '{}'::jsonb))) as mastered"),
        knex.raw("(select count(*) from jsonb_object_keys(coalesce(u.word_history, '{}'::jsonb))) as seen")
      )
      .orderBy('u.created_at', 'desc')
      .limit(PAGE_SIZE)
      .offset(offset);

    const total = Number(count);
    const [stats] = await knex('up_users as u')
      .leftJoin('up_users_role_lnk as l', 'l.user_id', 'u.id')
      .leftJoin('up_roles as r', 'r.id', 'l.role_id')
      .select(
        knex.raw('count(*) as total'),
        knex.raw("count(*) filter (where u.access_expires_at > ? and coalesce(r.type, '') not in ('admin', 'owner')) as paid", [now]),
        knex.raw('count(*) filter (where u.earned_bonus_month) as bonus')
      );

    ctx.body = {
      users: rows.map((u) => ({
        id: u.id,
        email: u.email,
        username: u.username,
        createdAt: u.created_at,
        role: u.role_name ?? null,
        roleType: u.role_type ?? null,
        accessExpiresAt: u.access_expires_at ?? null,
        blocked: !!u.blocked,
        provider: u.provider,
        mastered: Number(u.mastered) || 0,
        seen: Number(u.seen) || 0,
        studySeconds: u.study_seconds ?? 0,
        trialQuizScore: u.trial_quiz_score ?? null,
        earnedBonusMonth: !!u.earned_bonus_month,
      })),
      page,
      pageCount: pageCount(total),
      total,
      stats: { total: Number(stats.total), paid: Number(stats.paid), bonus: Number(stats.bonus) },
    };
  },

  /**
   * POST /study/admin/users/:id/block  { blocked }
   * A blocked account cannot sign in, and is signed out now. Same rules as
   * deleting: Admins block students, the Owner also blocks Admins.
   */
  async block(ctx: any) {
    if (!guard(ctx)) return;
    const id = validId(ctx.params.id);
    if (!id) return ctx.badRequest('Invalid user.');
    if (id === ctx.state.user.id) return ctx.badRequest('You cannot block your own account.');
    const blocked = ctx.request.body?.blocked !== false;
    const target = await strapi.db.query(USER).findOne({ where: { id }, populate: { role: true } });
    if (!target) return ctx.notFound('User not found.');
    if (isOwner(target)) return ctx.forbidden('The owner account cannot be blocked.');
    if (isAdmin(target) && !isOwner(ctx.state.user)) return ctx.forbidden('Only the owner can block an admin.');
    await strapi.db.query(USER).update({ where: { id }, data: { blocked } });
    if (blocked) {
      await knexSessions().where({ user_id: String(id), origin: 'users-permissions', status: 'active' }).update({ status: 'revoked' });
    }
    await audit(actor(ctx), blocked ? 'user.block' : 'user.unblock', target.email);
    ctx.body = { ok: true, blocked };
  },

  /** POST /study/admin/users/:id/extend  { months } */
  async extend(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const months = Math.min(12, Math.max(1, Number(ctx.request.body?.months ?? 1) || 1));
    const uid = validId(ctx.params.id);
    if (!uid) return ctx.badRequest('Invalid user.');
    const user = await strapi.db.query(USER).findOne({ where: { id: uid } });
    if (!user) return ctx.notFound('User not found.');
    const now = new Date();
    const current = user.accessExpiresAt ? new Date(user.accessExpiresAt) : null;
    const from = current && current > now ? current : now;
    const accessExpiresAt = addMonths(from, months).toISOString();
    await strapi.db.query(USER).update({ where: { id: user.id }, data: { accessExpiresAt } });
    await audit(actor(ctx), 'user.extend', user.email, { months, accessExpiresAt });
    ctx.body = { ok: true, accessExpiresAt };
  },

  /** POST /study/admin/users/:id/revoke — ends the pass now. */
  async revoke(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const id = validId(ctx.params.id);
    if (!id) return ctx.badRequest('Invalid user.');
    if (id === ctx.state.user.id) return ctx.badRequest('You cannot revoke your own access.');
    const user = await strapi.db.query(USER).findOne({ where: { id } });
    if (!user) return ctx.notFound('User not found.');
    await strapi.db.query(USER).update({ where: { id }, data: { accessExpiresAt: new Date().toISOString() } });
    await audit(actor(ctx), 'user.revoke', user.email, { was: user.accessExpiresAt ?? null });
    ctx.body = { ok: true };
  },

  /** POST /study/admin/users/:id/sign-out — signs the account out everywhere. */
  async signOut(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const id = validId(ctx.params.id);
    if (!id) return ctx.badRequest('Invalid user.');
    const user = await strapi.db.query(USER).findOne({ where: { id } });
    if (!user) return ctx.notFound('User not found.');
    const count = await knexSessions()
      .where({ user_id: String(id), origin: 'users-permissions', status: 'active' })
      .update({ status: 'revoked' });
    await audit(actor(ctx), 'user.sign-out', user.email, { sessions: count });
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
    await audit(actor(ctx), 'user.delete', target.email, { id });
    ctx.body = { ok: true };
  },

  /**
   * GET /study/admin/payments?status=pending|approved|rejected|all&q=&page=
   *
   * `q` matches the TrxID, sender number or the student's email. Each row
   * carries flags worth a second look before approving.
   */
  async payments(ctx: any) {
    if (!guard(ctx)) return;
    const { page, q, offset } = paging(ctx);
    const status = String(ctx.query?.status ?? 'all');
    const where: any = {};
    if (['pending', 'approved', 'rejected'].includes(status)) where.approval_status = status;
    if (q) {
      where.$or = [
        { transactionId: { $containsi: q } },
        { senderNumber: { $containsi: q } },
        { user: { email: { $containsi: q } } },
      ];
    }
    const [rows, total, pending] = await Promise.all([
      strapi.db.query(PAYMENT).findMany({
        where,
        populate: { user: { select: ['id', 'email'] } },
        orderBy: { id: 'desc' },
        limit: PAGE_SIZE,
        offset,
      }),
      strapi.db.query(PAYMENT).count({ where }),
      strapi.db.query(PAYMENT).count({ where: { approval_status: 'pending' } }),
    ]);

    // The same sending number used by more than one account.
    const senders = Array.from(new Set(rows.map((p: any) => p.senderNumber).filter(Boolean)));
    const shared = new Map<string, number>();
    if (senders.length) {
      const counts: any[] = await strapi.db
        .connection('payments as p')
        .join('payments_user_lnk as l', 'l.payment_id', 'p.id')
        .whereIn('p.sender_number', senders)
        .groupBy('p.sender_number')
        .select('p.sender_number', strapi.db.connection.raw('count(distinct l.user_id) as users'));
      for (const c of counts) shared.set(c.sender_number, Number(c.users));
    }

    ctx.body = {
      payments: rows.map((p: any) => {
        const flags: string[] = [];
        const plan = planFor(Number(p.baseMonths));
        if (!plan) flags.push(`Unknown package (${p.baseMonths} months)`);
        else if (plan.bdt !== p.amount) flags.push(`Amount ${p.amount}৳ but the package costs ${plan.bdt}৳ now`);
        if ((shared.get(p.senderNumber) ?? 0) > 1) flags.push(`Sender number used by ${shared.get(p.senderNumber)} accounts`);
        if (!p.user) flags.push('Account deleted');
        return {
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
          flags,
        };
      }),
      page,
      pageCount: pageCount(total),
      total,
      pending,
    };
  },

  /** GET /study/admin/sales — totals from approved payments (Owner). */
  async sales(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const knex = strapi.db.connection;
    const approved = () => knex('payments').where('approval_status', 'approved');
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const [[all], [month], byWallet, byPackage, byMonth] = await Promise.all([
      approved().select(knex.raw('coalesce(sum(amount), 0) as amount, count(*) as n')),
      approved()
        .where(knex.raw('coalesce(submitted_at, created_at)'), '>=', monthStart.toISOString())
        .select(knex.raw('coalesce(sum(amount), 0) as amount')),
      approved().groupBy('payment_method').select('payment_method as key', knex.raw('sum(amount) as amount, count(*) as n')),
      approved().groupBy('base_months').select('base_months as key', knex.raw('sum(amount) as amount, count(*) as n')),
      approved()
        .groupByRaw("to_char(coalesce(submitted_at, created_at), 'YYYY-MM')")
        .select(knex.raw("to_char(coalesce(submitted_at, created_at), 'YYYY-MM') as key, sum(amount) as amount, count(*) as n"))
        .orderBy('key', 'desc')
        .limit(24),
    ]);
    const rows = (list: any[]) => list.map((r) => ({ key: String(r.key), amount: Number(r.amount), count: Number(r.n) }));
    ctx.body = {
      revenue: Number(all.amount),
      payments: Number(all.n),
      thisMonth: Number(month.amount),
      byWallet: rows(byWallet),
      byPackage: rows(byPackage),
      byMonth: rows(byMonth),
      plans: PLANS,
    };
  },

  /** GET /study/admin/log?page= — the admin action log (Owner). */
  async log(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const { page, q, offset } = paging(ctx);
    const where: any = q
      ? { $or: [{ actor: { $containsi: q } }, { action: { $containsi: q } }, { target: { $containsi: q } }] }
      : {};
    const [rows, total] = await Promise.all([
      strapi.db.query('api::admin-log.admin-log').findMany({ where, orderBy: { id: 'desc' }, limit: PAGE_SIZE, offset }),
      strapi.db.query('api::admin-log.admin-log').count({ where }),
    ]);
    ctx.body = {
      entries: rows.map((r: any) => ({ id: r.id, actor: r.actor, action: r.action, target: r.target, details: r.details, at: r.createdAt })),
      page,
      pageCount: pageCount(total),
      total,
    };
  },

  /** POST /study/admin/payments/:id/approve */
  async approve(ctx: any) {
    if (!guard(ctx)) return;
    try {
      const payment = await strapi
        .service('api::payment.approval')
        .approvePayment(strapi, ctx.params.id, ctx.state.user.id, reviewer(ctx));
      await audit(actor(ctx), 'payment.approve', payment?.transactionId ?? ctx.params.id, {
        email: payment?.user?.email ?? null,
        amount: payment?.amount ?? null,
        periodEnd: payment?.periodEnd ?? null,
      });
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
      const payment = await strapi
        .service('api::payment.approval')
        .rejectPayment(strapi, ctx.params.id, ctx.state.user.id, reason, reviewer(ctx));
      await audit(actor(ctx), 'payment.reject', payment?.transactionId ?? ctx.params.id, {
        email: payment?.user?.email ?? null,
        reason,
      });
      ctx.body = { ok: true };
    } catch (err: any) {
      ctx.status = err.status ?? 400;
      ctx.body = { error: err.message ?? 'Could not reject this payment.' };
    }
  },

  /** GET /study/admin/words?q=&page= — the word list for the word table (Owner). */
  async words(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const { page, q, offset } = paging(ctx);
    const where: any = q
      ? {
          $or: [
            { word: { $containsi: q } },
            { meaningEn: { $containsi: q } },
            { meaningBn: { $containsi: q } },
            ...(validId(q) ? [{ masterId: Number(q) }] : []),
          ],
        }
      : {};
    const [rows, total] = await Promise.all([
      strapi.db.query('api::word.word').findMany({ where, orderBy: { masterId: 'asc' }, limit: PAGE_SIZE, offset }),
      strapi.db.query('api::word.word').count({ where }),
    ]);
    ctx.body = {
      words: rows.map((w: any) => ({
        masterId: w.masterId,
        word: w.word,
        pos: w.pos,
        meaningBn: w.meaningBn,
        meaningEn: w.meaningEn,
        syn: w.syn,
        ant: w.ant,
        sentence: w.sentence,
        isFreeTrial: !!w.isFreeTrial,
      })),
      page,
      pageCount: pageCount(total),
      total,
    };
  },

  /**
   * POST /study/admin/words  { words: [...], markFree, offset, dryRun }
   *
   * Upserts by card number. A word without a card number is numbered by its
   * place in the whole list: `offset` is where this batch starts, so batch 2
   * of a large import does not renumber (and overwrite) batch 1. With
   * `dryRun` nothing is written; the counts say what would happen.
   */
  async importWords(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const body = ctx.request.body ?? {};
    const list = body.words;
    const markFree = body.markFree === true;
    const dryRun = body.dryRun === true;
    const offset = Math.max(0, Number(body.offset) || 0);
    if (!Array.isArray(list) || !list.length) return ctx.badRequest('Send a non-empty "words" array.');
    if (list.length > MAX_BATCH) return ctx.badRequest(`At most ${MAX_BATCH} words per batch.`);

    const rows = list.map((w: any, i: number) => normaliseWord(w, offset + i, markFree));
    const errors: string[] = [];
    // Cards that already hold a different word: the import replaces it.
    const replaced: string[] = [];
    let created = 0;
    let updated = 0;
    // Within this batch: a card number or a word must not appear twice.
    const seenIds = new Map<number, string>();
    const seenWords = new Map<string, number>();

    for (const row of rows) {
      if (!Number.isInteger(row.masterId) || row.masterId < 1) {
        errors.push(`${row.word || '(no word)'}: invalid card number`);
        continue;
      }
      if (!row.word) {
        errors.push(`#${row.masterId}: missing word`);
        continue;
      }
      if (seenIds.has(row.masterId)) {
        errors.push(`#${row.masterId} ${row.word}: card number also used by ${seenIds.get(row.masterId)} in this file`);
        continue;
      }
      if (seenWords.has(row.word)) {
        errors.push(`${row.word}: listed twice in this file (cards #${seenWords.get(row.word)} and #${row.masterId})`);
        continue;
      }
      seenIds.set(row.masterId, row.word);
      seenWords.set(row.word, row.masterId);
      try {
        const existing = await strapi.db.query('api::word.word').findOne({ where: { masterId: row.masterId } });
        const clash = await strapi.db.query('api::word.word').findOne({ where: { word: row.word } });
        if (clash && clash.masterId !== row.masterId) {
          errors.push(`${row.word}: already card #${clash.masterId}`);
          continue;
        }
        if (existing) {
          if (existing.word !== row.word) replaced.push(`#${row.masterId}: ${existing.word} → ${row.word}`);
          if (!dryRun) await strapi.db.query('api::word.word').update({ where: { id: existing.id }, data: row });
          updated++;
        } else {
          if (!dryRun) await strapi.db.query('api::word.word').create({ data: row });
          created++;
        }
      } catch (err: any) {
        errors.push(`${row.word}: ${err?.message ?? 'save failed'}`);
      }
    }

    if (!dryRun) {
      invalidateWords();
      await audit(actor(ctx), 'words.import', `${rows.length} rows from #${offset + 1}`, {
        created,
        updated,
        replaced: replaced.length,
        skipped: errors.length,
        markFree,
      });
    }
    ctx.body = { created, updated, replaced, errors, dryRun };
  },

  /** DELETE /study/admin/words/:masterId */
  async deleteWord(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const masterId = validId(ctx.params.masterId);
    if (!masterId) return ctx.badRequest('Invalid card number.');
    const word = await strapi.db.query('api::word.word').findOne({ where: { masterId } });
    if (!word) return ctx.notFound('No card with that number.');
    await strapi.db.query('api::word.word').delete({ where: { id: word.id } });
    invalidateWords();
    await audit(actor(ctx), 'words.delete', `#${masterId} ${word.word}`);
    ctx.body = { ok: true, deleted: 1 };
  },

  /** PUT /study/admin/settings  { walletNumber } */
  async settings(ctx: any) {
    if (!ownerGuard(ctx)) return;
    const walletNumber = String(ctx.request.body?.walletNumber ?? '').trim();
    if (!/^01[3-9]\d{8}$/.test(walletNumber)) return ctx.badRequest('Enter an 11-digit mobile number starting with 01.');
    const store = strapi.store({ type: 'plugin', name: 'study', key: 'settings' });
    const current = ((await store.get()) as Record<string, unknown> | null) ?? {};
    await store.set({ value: { ...current, walletNumber } });
    await audit(actor(ctx), 'settings.wallet-number', walletNumber, { was: (current as any).walletNumber ?? null });
    ctx.body = { ok: true, walletNumber };
  },
};
