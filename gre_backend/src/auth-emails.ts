/**
 * The two account emails, and the users-permissions settings that control
 * them, as code.
 *
 * Strapi keeps both the email templates and the "advanced settings" in
 * core_store — rows an admin edits through the panel. That makes the single
 * most security-sensitive switch in the product (`email_confirmation`) a
 * piece of database state with no history, no review and no way to tell
 * staging from production. `syncAuthEmails` writes them from here on every
 * boot instead, so the settings move with the deploy.
 *
 * Both templates are bilingual, Bengali first, because the site defaults to
 * Bengali and most readers are in Bangladesh. One template per email rather
 * than per language: an email client is not a UI, there is no language
 * toggle in an inbox, and a reader who gets the wrong one has no recourse.
 */

// Placeholder until branding is decided; set BRAND_NAME to change it.
const BRAND = process.env.BRAND_NAME || 'GRE Vocab';

/** Where links in the emails should land. The frontend, never the API host. */
function frontendUrl(env: (key: string, fallback?: string) => string): string {
  return (env('FRONTEND_URL', 'http://localhost:3000') || '').replace(/\/+$/, '');
}

function sender(env: (key: string, fallback?: string) => string) {
  const email = env('EMAIL_FROM', 'onboarding@resend.dev');
  return { name: env('EMAIL_FROM_NAME', BRAND), email };
}

/**
 * One shared shell so the two emails look like they come from the same
 * place. Table layout and inline styles on purpose: Gmail strips <style>
 * blocks and Outlook ignores most of flexbox.
 */
function shell(bodyBn: string, bodyEn: string, button: { href: string; bn: string; en: string }) {
  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f3f4f6;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;">
    <table role="presentation" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;">
      <tr><td style="padding:28px 28px 8px 28px;">
        <p style="margin:0;font-size:15px;font-weight:600;color:#111827;">${BRAND}</p>
      </td></tr>
      <tr><td style="padding:8px 28px 0 28px;color:#374151;font-size:15px;line-height:1.7;">
        ${bodyBn}
      </td></tr>
      <tr><td style="padding:20px 28px;">
        <a href="${button.href}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;padding:11px 22px;border-radius:7px;font-size:14px;">
          ${button.bn} &nbsp;/&nbsp; ${button.en}
        </a>
      </td></tr>
      <tr><td style="padding:0 28px;color:#374151;font-size:15px;line-height:1.7;">
        ${bodyEn}
      </td></tr>
      <tr><td style="padding:20px 28px 28px 28px;">
        <p style="margin:0;color:#6b7280;font-size:12px;line-height:1.6;word-break:break-all;">
          বাটন কাজ না করলে এই লিংকটি ব্রাউজারে পেস্ট করুন / If the button does not work, paste this link into your browser:<br>
          <span style="color:#6b7280;">${button.href}</span>
        </p>
      </td></tr>
    </table>
  </body>
</html>`;
}

/**
 * `<%= CODE %>` and `<%= TOKEN %>` are filled in by the users-permissions
 * plugin at send time — they must survive this file as literal text.
 */
function confirmationTemplate(env: (key: string, fallback?: string) => string) {
  const href = `${frontendUrl(env)}/verify-email?token=<%= CODE %>`;
  return {
    display: 'Email.template.email_confirmation',
    icon: 'check-square',
    options: {
      from: sender(env),
      response_email: env('EMAIL_REPLY_TO', ''),
      object: `${BRAND} — ইমেইল নিশ্চিত করুন / Confirm your email`,
      message: shell(
        `<p style="margin:0 0 10px 0;">আপনার ${BRAND} অ্যাকাউন্ট প্রায় তৈরি। নিচের বাটনে ক্লিক করে ইমেইল ঠিকানাটি নিশ্চিত করুন, তারপরই লগইন করতে পারবেন।</p>
         <p style="margin:0;color:#6b7280;font-size:13px;">আপনি যদি অ্যাকাউন্ট খোলেননি, এই মেইলটি মুছে ফেলুন — কিছুই হবে না।</p>`,
        `<p style="margin:0 0 10px 0;">Your ${BRAND} account is almost ready. Confirm this email address with the button above and you can log in.</p>
         <p style="margin:0;color:#6b7280;font-size:13px;">If you did not sign up, just delete this message — nothing will happen.</p>`,
        { href, bn: 'ইমেইল নিশ্চিত করুন', en: 'Confirm email' }
      ),
    },
  };
}

function resetTemplate(env: (key: string, fallback?: string) => string) {
  const href = `${frontendUrl(env)}/reset-password?code=<%= TOKEN %>`;
  return {
    display: 'Email.template.reset_password',
    icon: 'sync',
    options: {
      from: sender(env),
      response_email: env('EMAIL_REPLY_TO', ''),
      object: `${BRAND} — পাসওয়ার্ড রিসেট / Reset your password`,
      message: shell(
        `<p style="margin:0 0 10px 0;">আপনার ${BRAND} অ্যাকাউন্টের পাসওয়ার্ড রিসেট করার অনুরোধ এসেছে। নিচের বাটনে ক্লিক করে নতুন পাসওয়ার্ড দিন।</p>
         <p style="margin:0;color:#6b7280;font-size:13px;">আপনি অনুরোধ না করে থাকলে এই মেইলটি উপেক্ষা করুন — আপনার পাসওয়ার্ড অপরিবর্তিত থাকবে।</p>`,
        `<p style="margin:0 0 10px 0;">Someone asked to reset the password on your ${BRAND} account. Use the button above to choose a new one.</p>
         <p style="margin:0;color:#6b7280;font-size:13px;">If that was not you, ignore this message — your password stays as it is.</p>`,
        { href, bn: 'নতুন পাসওয়ার্ড দিন', en: 'Set a new password' }
      ),
    },
  };
}

/**
 * Writes both templates and the advanced settings into core_store.
 *
 * `email_confirmation` is deliberately env-gated and defaults to OFF. Turning
 * it on while the sender domain is unverified would lock every new signup out
 * of an account they cannot confirm, because the mail never arrives. It flips
 * on with one Railway variable once Resend reports the domain verified.
 */
export async function syncAuthEmails(strapi: any) {
  const env = (key: string, fallback = '') => process.env[key] ?? fallback;
  const frontend = frontendUrl(env);

  const verificationOn = String(process.env.EMAIL_VERIFICATION_ENABLED) === 'true';

  const emailStore = strapi.store({ type: 'plugin', name: 'users-permissions', key: 'email' });
  await emailStore.set({
    value: {
      email_confirmation: confirmationTemplate(env),
      reset_password: resetTemplate(env),
    },
  });

  const advancedStore = strapi.store({ type: 'plugin', name: 'users-permissions', key: 'advanced' });
  const advanced = (await advancedStore.get()) ?? {};

  await advancedStore.set({
    value: {
      ...advanced,
      unique_email: true,
      allow_register: true,
      email_confirmation: verificationOn,
      // `<%= URL %>` in the reset template resolves to this.
      email_reset_password: `${frontend}/reset-password`,
      // Where Strapi sends the browser after it accepts a confirmation token.
      email_confirmation_redirection: `${frontend}/verify-email?confirmed=1`,
    },
  });

  await grandfatherExistingUsers(strapi, verificationOn);

  strapi.log.info(
    `[bootstrap] auth emails synced — links point at ${frontend}, ` +
      `email_confirmation=${verificationOn ? 'ON' : 'off'}`
  );

  if (verificationOn && !process.env.EMAIL_FROM) {
    strapi.log.error(
      '[bootstrap] EMAIL_VERIFICATION_ENABLED=true but EMAIL_FROM is unset, so mail goes out as ' +
        'onboarding@resend.dev — Resend only delivers that to the account owner. New signups will ' +
        'be unable to confirm. Set EMAIL_FROM to an address on a verified domain.'
    );
  }
}

/**
 * Marks every account that existed before verification was switched on as
 * confirmed, exactly once.
 *
 * Strapi's login check is `if (email_confirmation && !user.confirmed) reject`
 * — it does not care how old the account is. So the instant this feature goes
 * live, every user created before today, none of whom was ever sent a link
 * and some of whom have paid, is locked out of their own account.
 *
 * That is a migration, and a migration that lives in someone's memory as "run
 * the script first" is a migration that eventually does not get run. Doing it
 * here means the fix ships with the switch and cannot be forgotten.
 *
 * The marker is what keeps this honest: it runs on the first boot with
 * verification on and never again, so a genuinely unconfirmed signup from
 * next week is not quietly waved through by a later restart.
 */
async function grandfatherExistingUsers(strapi: any, verificationOn: boolean) {
  if (!verificationOn) return;

  const marker = strapi.store({
    type: 'plugin',
    name: 'users-permissions',
    key: 'verification-grandfathered',
  });

  if (await marker.get()) return;

  const { count } = await strapi.db
    .query('plugin::users-permissions.user')
    .updateMany({ where: { confirmed: false }, data: { confirmed: true } });

  await marker.set({ value: { at: new Date().toISOString(), count } });

  strapi.log.warn(
    `[bootstrap] email verification switched on — grandfathered ${count} pre-existing ` +
      'account(s) as confirmed so they are not locked out. This runs once.'
  );
}
