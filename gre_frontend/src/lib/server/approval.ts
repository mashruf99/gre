import { backendFetch, type ProfilePayload } from './backend';

/**
 * The approval gate, in one place.
 *
 * This check is the only thing between an unapproved account and a paid
 * session, and there are now two doors it has to cover: the password login
 * and the Google callback. It was written inline in the login route, which
 * was fine while there was one door — a second copy is how the two drift
 * apart, and the copy that drifts is the one nobody is looking at.
 *
 * It fails CLOSED. An unreadable profile is not a pass: treating one as
 * "approved" meant anyone who could make this call fail — by saturating the
 * rate limiter, say — could let themselves in.
 */
export type ApprovalResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

export async function checkApproval(
  jwt: string,
  identity: Record<string, string>
): Promise<ApprovalResult> {
  const profile = await backendFetch('/api/my-profile', {
    headers: { Authorization: `Bearer ${jwt}`, ...identity },
  });

  if (!profile.ok) {
    console.error(`[approval] profile check failed with ${profile.status}`);
    return {
      ok: false,
      status: 503,
      error: 'Could not verify your account right now. Please try again.',
    };
  }

  const approvalStatus = (profile.body as ProfilePayload)?.user?.approvalStatus;

  if (approvalStatus === 'approved') return { ok: true };

  if (approvalStatus === 'pending') {
    return { ok: false, status: 403, error: 'Your account is awaiting admin approval.' };
  }

  if (approvalStatus === 'rejected') {
    return {
      ok: false,
      status: 403,
      error: 'Your account access has been denied. Contact the administrator.',
    };
  }

  // An unknown or missing status is not a pass.
  console.error(`[approval] unexpected approvalStatus: ${approvalStatus}`);
  return { ok: false, status: 403, error: 'Your account is not approved yet.' };
}

/**
 * The session cookie, written identically wherever a session begins.
 *
 * Any difference between the login route's cookie and the Google route's
 * cookie — a missing `httpOnly`, a `sameSite` of `none` — would be a security
 * difference, so the options live here rather than being typed out twice.
 */
export function sessionCookie(jwt: string) {
  return {
    name: 'jwt',
    value: jwt,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    // Matches the backend session (config/plugins.ts, 24h): a longer cookie
    // would only carry a token the backend no longer accepts.
    maxAge: 60 * 60 * 24,
  };
}
