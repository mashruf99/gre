/**
 * The Strapi admin panel (localhost:1337/admin) for staff who are not you.
 *
 * "Payment Manager" is a panel role that can:
 *   - see every payment (the payment history) and approve or reject pending ones
 *   - see users, and delete student accounts
 * and nothing else: no words, no settings, no editing users or amounts.
 *
 * Its permissions are rewritten on every boot, so a box ticked by hand in
 * Settings → Roles does not quietly widen it. Invite people under
 * Settings → Users and give them this role; you stay Super Admin.
 *
 * Approving in the panel runs the same approval as the website (the pass is
 * extended, the bonus month is spent), from the payment's lifecycle hook.
 */

export const PAYMENT_MANAGER = {
  code: 'payment-manager',
  name: 'Payment Manager',
  description: 'Approves or rejects payments, sees payment history, deletes student accounts',
};

const PAYMENT = 'api::payment.payment';
const USER = 'plugin::users-permissions.user';

const PAYMENT_FIELDS = [
  'user',
  'transactionId',
  'paymentMethod',
  'senderNumber',
  'amount',
  'approval_status',
  'rejectionReason',
  'periodStart',
  'periodEnd',
  'submittedAt',
  'reviewedBy',
  'reviewedAt',
  'verifiedBy',
  'baseMonths',
  'bonusMonths',
  'totalMonths',
];

/** Only the decision itself can be edited, never the amount or the TrxID. */
const PAYMENT_EDITABLE = ['approval_status', 'rejectionReason'];

const USER_FIELDS = ['username', 'email', 'provider', 'confirmed', 'blocked', 'role', 'accessExpiresAt', 'payments'];

const PERMISSIONS = [
  { action: 'plugin::content-manager.explorer.read', subject: PAYMENT, properties: { fields: PAYMENT_FIELDS }, conditions: [] },
  { action: 'plugin::content-manager.explorer.update', subject: PAYMENT, properties: { fields: PAYMENT_EDITABLE }, conditions: [] },
  { action: 'plugin::content-manager.explorer.read', subject: USER, properties: { fields: USER_FIELDS }, conditions: [] },
  { action: 'plugin::content-manager.explorer.delete', subject: USER, properties: {}, conditions: [] },
];

export async function syncPanelRoles(strapi: any) {
  const roles = strapi.service('admin::role');
  let role = await roles.findOne({ code: PAYMENT_MANAGER.code });
  if (!role) {
    role = await roles.create(PAYMENT_MANAGER);
    strapi.log.info(`[bootstrap] created panel role ${PAYMENT_MANAGER.name}`);
  }
  await roles.assignPermissions(role.id, PERMISSIONS);
}

/** The signed-in panel user for this request, or null outside the panel. */
async function panelUser(strapi: any) {
  const ctx = strapi.requestContext?.get?.();
  if (ctx?.state?.auth?.strategy?.name !== 'admin' || !ctx.state.user) return null;
  const user = ctx.state.user;
  if (Array.isArray(user.roles)) return user;
  return strapi.db.query('admin::user').findOne({ where: { id: user.id }, populate: ['roles'] });
}

const isSuperAdmin = (u: any) => (u?.roles ?? []).some((r: any) => r.code === 'strapi-super-admin');

/**
 * Website staff (Admin and Owner accounts) can be deleted in the panel only
 * by a Super Admin. A Payment Manager deletes students.
 */
export function protectStaffAccounts(strapi: any) {
  const check = async (where: any) => {
    const actor = await panelUser(strapi);
    if (!actor) return;
    const targets: any[] = await strapi.db.query(USER).findMany({ where, populate: { role: true } });
    if (!isSuperAdmin(actor) && targets.some((t) => ['admin', 'owner'].includes(t.role?.type))) {
      const { errors } = require('@strapi/utils');
      throw new errors.ApplicationError('Only a Super Admin can delete a website Admin or Owner account.');
    }
    const { audit } = require('./utils/audit');
    for (const t of targets) await audit(`${actor.email} (Strapi panel)`, 'user.delete', t.email, { id: t.id });
  };
  strapi.db.lifecycles.subscribe({
    models: [USER],
    async beforeDelete(event: any) {
      await check(event.params.where);
    },
    async beforeDeleteMany(event: any) {
      await check(event.params.where);
    },
  });
}

/** Who reviewed a payment in the panel, as stored on the payment. */
export async function panelReviewer(strapi: any): Promise<string | null> {
  const u = await panelUser(strapi);
  return u ? `${u.email} (Strapi panel)` : null;
}
