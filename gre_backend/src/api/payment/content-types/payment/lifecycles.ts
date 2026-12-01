import { errors } from '@strapi/utils';
import { panelReviewer } from '../../../../panel-roles';
import { paymentRejected } from '../../../../utils/notify';
import { audit } from '../../../../utils/audit';

const { ApplicationError } = errors;

export default {
  async beforeCreate(event: any) {
    const { data } = event.params;

    if (!data.transactionId) return;

    const existing = await strapi.db.query('api::payment.payment').findOne({
      where: { transactionId: data.transactionId },
    });

    if (existing) {
      throw new ApplicationError(
        'This transaction ID has already been used. If you believe this is a mistake, contact support.'
      );
    }
  },

  /**
   * A decision made by editing the payment (the Strapi panel) goes through
   * the same rules as the website's Approve / Reject buttons:
   *   - only a pending payment can be decided, and a decision is final
   *   - approving extends the student's pass and spends the bonus month
   *   - rejecting needs a reason
   * The website's own buttons claim the row directly and never pass through
   * here with a status change.
   */
  async beforeUpdate(event: any) {
    const data = event.params.data ?? {};
    const next = data.approval_status;
    if (next === undefined) return;

    const current = await strapi.db.query('api::payment.payment').findOne({ where: event.params.where });
    if (!current || next === current.approval_status) return;

    if (current.approval_status !== 'pending') {
      throw new ApplicationError(
        `This payment is already ${current.approval_status}. A decision cannot be changed.`
      );
    }

    const reviewer = (await panelReviewer(strapi)) ?? 'Strapi panel';

    if (next === 'approved') {
      // Runs the real approval (claims the row, extends the pass). The status
      // and period are written there, so they are left out of this update.
      await strapi.service('api::payment.approval').approvePayment(strapi, current.documentId, null, reviewer);
      await audit(reviewer, 'payment.approve', current.transactionId, { amount: current.amount });
      delete data.approval_status;
      delete data.periodStart;
      delete data.periodEnd;
      return;
    }

    if (next === 'rejected') {
      const reason = String(data.rejectionReason ?? current.rejectionReason ?? '').trim();
      if (!reason) throw new ApplicationError('Write a rejection reason before rejecting this payment.');
      data.rejectionReason = reason;
      data.reviewedBy = reviewer;
      data.reviewedAt = new Date().toISOString();
      event.state = { ...(event.state ?? {}), rejectedId: current.id };
      await audit(reviewer, 'payment.reject', current.transactionId, { reason });
      return;
    }

    throw new ApplicationError('A decided payment cannot go back to pending.');
  },

  /** Tells the student once a panel rejection is saved. */
  async afterUpdate(event: any) {
    const id = event.state?.rejectedId;
    if (!id) return;
    const p = await strapi.db.query('api::payment.payment').findOne({ where: { id }, populate: { user: { select: ['email'] } } });
    if (p?.user?.email) void paymentRejected(p.user.email, p.rejectionReason ?? '', p.transactionId);
  },
};
