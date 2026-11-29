'use strict';

/**
 * Strapi email provider that talks HTTPS, not SMTP.
 *
 * WHY THIS EXISTS
 *
 * The backend used `@strapi/provider-email-nodemailer` pointed at
 * smtp.resend.com:465. Railway only permits outbound SMTP on the Pro plan and
 * above — below that the connection is refused, so mail never leaves and
 * nothing in the app notices. Their own docs recommend an HTTPS email API on
 * every plan, Pro included. Port 443 is never blocked.
 *
 * It lives in the repo rather than coming from npm so that moving off Resend
 * later is an edit, not a migration: everything Resend-specific is in
 * `toResendPayload` and `RESEND_ENDPOINT` below. Mailgun, Postmark, Brevo and
 * SendGrid all take the same shape of request — an API key in a header and a
 * JSON body — so swapping means rewriting one small function.
 *
 * Attachments are not implemented. Nothing in this app sends them, and a
 * silent half-implementation is worse than an honest absence.
 */

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

/** Hard ceiling on a send, so a hanging API cannot stall a signup request. */
const TIMEOUT_MS = 10_000;

/** Strapi hands `to`/`cc`/`bcc` as either a string or an array. */
function asList(value) {
  if (!value) return undefined;
  const list = (Array.isArray(value) ? value : [value]).filter(Boolean);
  return list.length ? list : undefined;
}

/**
 * `from` arrives as "Name <addr>" from users-permissions, but a bare address
 * from a direct `send()` call, and occasionally as { name, email }.
 */
function asAddress(value) {
  if (!value) return undefined;
  if (typeof value === 'string') return value;
  if (value.email) return value.name ? `${value.name} <${value.email}>` : value.email;
  return undefined;
}

/** Everything Resend-specific lives here. Rewrite this to change provider. */
function toResendPayload({ from, to, cc, bcc, replyTo, subject, text, html }) {
  const payload = {
    from,
    to,
    subject,
    ...(html ? { html } : {}),
    ...(text ? { text } : {}),
    ...(cc ? { cc } : {}),
    ...(bcc ? { bcc } : {}),
    ...(replyTo ? { reply_to: replyTo } : {}),
  };
  return payload;
}

/**
 * With no API key configured, print the message instead of sending it.
 *
 * This is what makes the signup and password-reset flows testable on a laptop
 * with no Resend account and no mail server: the confirmation link lands in
 * the terminal. It refuses to do this in production, where swallowing mail
 * silently would hide exactly the failure this provider was written to fix.
 */
function logInstead(payload) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'Email API key is not configured. Set EMAIL_API_KEY (or RESEND_API_KEY) — ' +
        'refusing to drop mail silently in production.'
    );
  }

  const body = payload.text || payload.html || '';
  const links = body.match(/https?:\/\/[^\s"'<>]+/g) ?? [];

  console.log(
    [
      '',
      '──────── email (not sent: no API key) ────────',
      `to:      ${[].concat(payload.to).join(', ')}`,
      `from:    ${payload.from}`,
      `subject: ${payload.subject}`,
      ...(links.length ? ['links:', ...links.map((l) => `  ${l}`)] : []),
      '──────────────────────────────────────────────',
      '',
    ].join('\n')
  );
}

module.exports = {
  init(providerOptions = {}, settings = {}) {
    const apiKey =
      providerOptions.apiKey || process.env.EMAIL_API_KEY || process.env.RESEND_API_KEY;

    return {
      async send(options = {}) {
        const from = asAddress(options.from) || asAddress(settings.defaultFrom);
        const to = asList(options.to);
        const replyTo = asAddress(options.replyTo) || asAddress(settings.defaultReplyTo);

        if (!from) throw new Error('No sender address: set EMAIL_FROM.');
        if (!to) throw new Error('No recipient address.');

        const payload = toResendPayload({
          from,
          to,
          cc: asList(options.cc),
          bcc: asList(options.bcc),
          replyTo,
          subject: options.subject,
          text: options.text,
          html: options.html,
        });

        if (!apiKey) return logInstead(payload);

        let res;
        try {
          res = await fetch(RESEND_ENDPOINT, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(TIMEOUT_MS),
          });
        } catch (err) {
          // A timeout or DNS failure. Named explicitly because the symptom
          // people will look for is "the email never arrived".
          throw new Error(`Email API unreachable: ${err?.message ?? err}`);
        }

        if (!res.ok) {
          const detail = await res.text().catch(() => '');
          // 403 here is almost always the onboarding@resend.dev sender, which
          // only delivers to the inbox owning the Resend account.
          throw new Error(
            `Email API refused the message (${res.status}): ${detail.slice(0, 300)}`
          );
        }

        return res.json().catch(() => ({}));
      },
    };
  },
};
