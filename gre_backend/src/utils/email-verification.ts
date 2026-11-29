/**
 * Shared helpers for "is this a real person" email verification.
 *
 * There are two ways to become a user here — `register-free` and
 * `register-with-payment` — and a verification check that covers only one of
 * them is not a check at all, just a longer signup form. Both controllers go
 * through this module so the two paths cannot drift apart.
 */

/**
 * The master switch, read from the environment at call time rather than
 * captured at import, so a restart is enough to flip it.
 *
 * Off by default on purpose: with an unverified sending domain the
 * confirmation mail never arrives, and a user who cannot confirm cannot log
 * in. Turning this on before Resend reports the domain verified would close
 * the front door on every new signup.
 */
export function verificationEnabled(): boolean {
  return String(process.env.EMAIL_VERIFICATION_ENABLED) === 'true';
}

/**
 * Sends the confirmation mail, generating and storing the token as a side
 * effect. Returns false instead of throwing: the account already exists by
 * this point, so a mail failure must not turn into a 500 that tells the user
 * signup failed. They can ask for the mail again from /verify-email.
 */
export async function sendConfirmation(strapi: any, user: any): Promise<boolean> {
  try {
    await strapi.plugin('users-permissions').service('user').sendConfirmationEmail(user);
    return true;
  } catch (err: any) {
    strapi.log.error(
      `[verify] confirmation mail to user ${user?.id} failed: ${err?.message ?? err}`
    );
    return false;
  }
}

/** The response both registration paths return when verification is on. */
export function pendingVerificationBody(email: string, sent: boolean) {
  return {
    data: {
      requiresVerification: true,
      emailSent: sent,
      email,
      message: sent
        ? 'Account created. Check your email for the confirmation link before logging in.'
        : 'Account created, but the confirmation email could not be sent. Request a new one.',
    },
  };
}
