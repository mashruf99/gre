import { errors } from '@strapi/utils';
import { paymentApproved, paymentRejected } from '../../../utils/notify';

const { ApplicationError, NotFoundError, ValidationError } = errors;

/** Calendar months, so a pass bought on the 31st ends on the last day of the month. */
function addMonths(from: Date, months: number): Date {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

const SAFE_USER_FIELDS = [
  'id',
  'documentId',
  'username',
  'email',
  'approvalStatus',
  'accessExpiresAt',
];

export default {
  /**
   * Approve a pending payment.
   *
   * Side effects:
   *  - User:    accessExpiresAt = periodEnd, approvalStatus = approved
   *  - Payment: approval_status=approved, periodStart=startFrom,
   *             periodEnd=startFrom+totalMonths, verifiedBy=adminId,
   *             submittedAt set if missing
   *
   * Concurrency: the payment is CLAIMED with a conditional update
   * (WHERE approval_status = 'pending') inside a transaction. Reading the
   * status and then writing it is not safe — two admin clicks, or one
   * double-submitted request, both read 'pending' and both extend the
   * subscription, giving two passes for one payment. The claim either affects
   * exactly one row or none, so only one caller proceeds.
   *
   * Atomicity: the user extension happens in the same transaction as the
   * claim, so a crash between them rolls both back rather than leaving the
   * payment pending against an already-extended user.
   */
  async approvePayment(
    strapi: any,
    paymentDocumentId: string,
    adminId: number | null,
    reviewedBy: string | null = null
  ) {
    if (!paymentDocumentId) {
      throw new ValidationError('Payment documentId is required');
    }

    const payment = await strapi.db.query('api::payment.payment').findOne({
      where: { documentId: paymentDocumentId },
      populate: {
        user: { select: ['id', 'documentId', 'accessExpiresAt'] },
      },
    });

    if (!payment) {
      throw new NotFoundError('Payment not found');
    }

    if (payment.approval_status !== 'pending') {
      throw new ValidationError(
        `Payment is already ${payment.approval_status}. Only pending payments can be approved.`
      );
    }

    if (!payment.user) {
      throw new ApplicationError('Payment has no associated user');
    }

    await strapi.db.transaction(async ({ trx }: any) => {
      // Re-read the user's expiry inside the transaction: a concurrent
      // approval may have moved it since the check above.
      const freshUser = await strapi.db
        .query('plugin::users-permissions.user')
        .findOne({
          where: { id: payment.user.id },
          select: ['id', 'accessExpiresAt'],
        });

      const now = new Date();
      // Extend from whichever is later: now, or the existing expiry, so an
      // early renewal doesn't sacrifice the days already paid for.
      const currentExpiry = freshUser?.accessExpiresAt
        ? new Date(freshUser.accessExpiresAt)
        : null;
      const startFrom = currentExpiry && currentExpiry > now ? currentExpiry : now;
      const periodEnd = addMonths(startFrom, Math.max(1, Number(payment.totalMonths) || 1));

      // Claim the payment. Conditional on it still being pending, so a second
      // concurrent approval affects zero rows and bails out below.
      const claimed = await strapi.db
        .connection('payments')
        .transacting(trx)
        .where({ id: payment.id, approval_status: 'pending' })
        .update({
          approval_status: 'approved',
          // periodStart is when the paid period actually begins, which is not
          // "now" for an early renewal.
          period_start: startFrom.toISOString(),
          period_end: periodEnd.toISOString(),
          submitted_at: payment.submittedAt ?? now.toISOString(),
          reviewed_by: reviewedBy,
          reviewed_at: now.toISOString(),
          updated_at: now.toISOString(),
        });

      if (!claimed) {
        throw new ValidationError(
          'This payment was already processed. Refresh to see its current status.'
        );
      }

      if (adminId) {
        await strapi.db.query('api::payment.payment').update({
          where: { id: payment.id },
          data: { verifiedBy: adminId },
        });
      }

      await strapi.db.query('plugin::users-permissions.user').update({
        where: { id: payment.user.id },
        data: {
          accessExpiresAt: periodEnd.toISOString(),
          approvalStatus: 'approved',
          // The assessment bonus is a one-time extra month: spent once paid out.
          ...(Number(payment.bonusMonths) > 0
            ? { earnedBonusMonth: false, bonusUsedAt: now.toISOString() }
            : {}),
        },
      });
    });

    // Re-fetch so the response reflects post-commit state and never leaks the
    // password hash.
    const fresh = await strapi.db.query('api::payment.payment').findOne({
      where: { id: payment.id },
      populate: {
        user: { select: SAFE_USER_FIELDS },
      },
    });

    if (fresh?.user?.email && fresh.periodEnd) {
      void paymentApproved(fresh.user.email, Number(fresh.totalMonths) || 1, fresh.periodEnd);
    }
    return fresh;
  },

  /**
   * Reject a pending payment.
   *
   * Side effects:
   *  - Payment: approval_status=rejected, rejectionReason=<reason>, verifiedBy=adminId
   *  - User:    UNCHANGED (user stays 'pending' so they can resubmit a corrected TrxID)
   *
   * Idempotency: throws if the payment is not currently 'pending'.
   */
  async rejectPayment(
    strapi: any,
    paymentDocumentId: string,
    adminId: number | null,
    reason: string,
    reviewedBy: string | null = null
  ) {
    if (!paymentDocumentId) {
      throw new ValidationError('Payment documentId is required');
    }

    if (!reason || typeof reason !== 'string' || reason.trim().length === 0) {
      throw new ValidationError('A rejection reason is required');
    }

    const payment = await strapi.db.query('api::payment.payment').findOne({
      where: { documentId: paymentDocumentId },
    });

    if (!payment) {
      throw new NotFoundError('Payment not found');
    }

    if (payment.approval_status !== 'pending') {
      throw new ValidationError(
        `Payment is already ${payment.approval_status}. Only pending payments can be rejected.`
      );
    }

    const claimed = await strapi.db
      .connection('payments')
      .where({ id: payment.id, approval_status: 'pending' })
      .update({
        approval_status: 'rejected',
        rejection_reason: reason.trim(),
        reviewed_by: reviewedBy,
        reviewed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });

    if (!claimed) {
      throw new ValidationError(
        'This payment was already processed. Refresh to see its current status.'
      );
    }

    if (adminId) {
      await strapi.db.query('api::payment.payment').update({
        where: { id: payment.id },
        data: { verifiedBy: adminId },
      });
    }

    const updated = await strapi.db.query('api::payment.payment').findOne({
      where: { id: payment.id },
      populate: {
        user: { select: SAFE_USER_FIELDS },
      },
    });

    if (updated?.user?.email) void paymentRejected(updated.user.email, reason.trim(), updated.transactionId);
    return updated;
  },

  /**
   * Fast check — is this user's subscription currently active?
   *
   * Uses the denormalized User.accessExpiresAt field for a single indexed read.
   *
   * Returns false if:
   *  - user not found
   *  - accessExpiresAt is null/empty (never approved)
   *  - accessExpiresAt is in the past (expired)
   */
  async hasActiveSubscription(strapi: any, userId: number): Promise<boolean> {
    if (!userId) return false;

    const user = await strapi.db.query('plugin::users-permissions.user').findOne({
      where: { id: userId },
      select: ['id', 'accessExpiresAt'],
    });

    if (!user || !user.accessExpiresAt) {
      return false;
    }

    return new Date(user.accessExpiresAt).getTime() > Date.now();
  },
};
