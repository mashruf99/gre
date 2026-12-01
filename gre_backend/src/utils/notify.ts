/**
 * Payment emails: the student hears when a payment is approved or rejected,
 * the owners hear when one is submitted. Without EMAIL_API_KEY (local
 * development) the email provider prints the mail in the backend terminal.
 *
 * Never throws: a mail that fails to send must not undo an approval.
 */
const BRAND = process.env.BRAND_NAME || 'GRE Vocab';

const frontend = () => (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');

const ownerEmails = () =>
  String(process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);

const escape = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });

function page(lines: string[], button?: { href: string; label: string }) {
  const body = lines.map((l) => `<p style="margin:0 0 12px 0;">${l}</p>`).join('');
  const cta = button
    ? `<p style="margin:18px 0 0 0;"><a href="${button.href}" style="display:inline-block;background:#111827;color:#fff;text-decoration:none;padding:11px 22px;border-radius:7px;font-size:14px;">${button.label}</a></p>`
    : '';
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f3f4f6;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;">
<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:28px;color:#374151;font-size:15px;line-height:1.7;">
<p style="margin:0 0 16px 0;font-weight:600;color:#111827;">${BRAND}</p>${body}${cta}</div></body></html>`;
}

async function send(to: string | string[], subject: string, html: string, text: string) {
  try {
    await strapi.plugin('email').service('email').send({ to, subject, html, text });
  } catch (err) {
    strapi.log.warn(`[notify] could not send "${subject}" to ${to}: ${(err as Error).message}`);
  }
}

export async function paymentApproved(email: string, months: number, periodEnd: string) {
  const until = day(periodEnd);
  await send(
    email,
    `${BRAND} — পেমেন্ট অনুমোদিত / Payment approved`,
    page(
      [
        `আপনার পেমেন্ট অনুমোদিত হয়েছে। ${months} মাসের পাস চালু — ${until} পর্যন্ত সব শব্দ খোলা।`,
        `Your payment is approved. Your ${months}-month pass is active until <b>${until}</b>: every word and every quiz is open.`,
      ],
      { href: `${frontend()}/study`, label: 'Start studying' }
    ),
    `Your payment is approved. Your ${months}-month pass is active until ${until}. ${frontend()}/study`
  );
}

export async function paymentRejected(email: string, reason: string, transactionId: string) {
  await send(
    email,
    `${BRAND} — পেমেন্ট যাচাই হয়নি / Payment not verified`,
    page(
      [
        `আপনার পেমেন্ট (TrxID ${escape(transactionId)}) যাচাই করা যায়নি। কারণ: ${escape(reason)}`,
        `We could not verify your payment (TrxID ${escape(transactionId)}). Reason: <b>${escape(reason)}</b>`,
        'Check the TrxID in your wallet SMS and submit again, or contact us if you think this is a mistake.',
      ],
      { href: `${frontend()}/study`, label: 'Submit again' }
    ),
    `We could not verify your payment (TrxID ${transactionId}). Reason: ${reason}. Submit again at ${frontend()}/study`
  );
}

export async function paymentSubmitted(p: { email: string; amount: number; wallet: string; transactionId: string; totalMonths: number }) {
  const to = ownerEmails();
  if (!to.length) return;
  await send(
    to,
    `${BRAND} — new payment to verify (${p.amount}৳ ${p.wallet})`,
    page(
      [
        `<b>${escape(p.email)}</b> sent ${p.amount}৳ with ${escape(p.wallet)} for ${p.totalMonths} month(s).`,
        `TrxID: <b>${escape(p.transactionId)}</b>`,
      ],
      { href: `${frontend()}/admin`, label: 'Open payments' }
    ),
    `${p.email} sent ${p.amount} BDT with ${p.wallet} (TrxID ${p.transactionId}). Verify at ${frontend()}/admin`
  );
}
