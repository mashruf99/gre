import { NextRequest, NextResponse } from 'next/server';
import {
  backendFetch,
  errorMessage,
  identityHeaders,
  type AuthPayload,
} from '@/lib/server/backend';
import { checkApproval, sessionCookie } from '@/lib/server/approval';

/**
 * GET /api/auth/google/callback
 *
 * Where Strapi returns the browser once Google has approved the sign-in, and
 * the reason this feature needed an endpoint at all.
 *
 * Strapi's own /api/auth/google/callback answers with JSON — `{ jwt, user }`
 * — which is useless as a browser destination: the user would be looking at
 * a page of JSON with a bearer token in it, and nothing would have set the
 * httpOnly cookie this app authenticates with. So Strapi is configured to
 * send the browser here instead (see gre_backend/src/google-auth.ts), and
 * this route does the last three steps server-side:
 *
 *   1. exchange Google's access token for ours, by calling the endpoint
 *      Strapi would have shown the user
 *   2. apply the same approval gate a password login applies
 *   3. set the same httpOnly cookie a password login sets, then redirect
 *      somewhere clean
 *
 * ── On the token in this URL ──
 * Strapi's OAuth middleware redirects here with Google's access token in the
 * query string (`url.search = params.toString()` in its oauth-connect util),
 * so it does reach the browser's address bar for one navigation. That is
 * Google's token, not ours: it carries the `email` scope only, it is
 * short-lived, and by the time this route answers it has already been spent.
 * Our own JWT never appears in a URL — that is the point of this route. For
 * the same reason nothing here logs `request.url`; the message below is built
 * from named parameters only.
 */

/** Our own origin, from the request. Never from a query parameter. */
function appUrl(request: NextRequest, path: string): URL {
  return new URL(path, request.nextUrl.origin);
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;

  // Google said no, or Strapi could not complete the exchange. Both arrive as
  // `error`, courtesy of redirectWithPayload.
  const oauthError = params.get('error');

  if (oauthError) {
    console.error(`[google] provider returned error: ${oauthError}`);
    return NextResponse.redirect(appUrl(request, '/login?error=google_denied'));
  }

  const accessToken = params.get('access_token');

  if (!accessToken) {
    console.error('[google] callback reached with no access_token');
    return NextResponse.redirect(appUrl(request, '/login?error=google_failed'));
  }

  try {
    const identity = identityHeaders(request);

    // The endpoint Strapi would otherwise have shown the user. It verifies
    // the token with Google, finds or creates the account, and mints our JWT.
    const exchange = await backendFetch(
      `/api/auth/google/callback?access_token=${encodeURIComponent(accessToken)}`,
      { headers: identity }
    );

    const data = exchange.body as AuthPayload;

    if (!exchange.ok || !data?.jwt) {
      const message = errorMessage(exchange.body, 'Google sign-in failed');
      console.error(`[google] exchange failed (${exchange.status}): ${message}`);

      // Strapi's wording when the address already belongs to a password
      // account. `unique_email` is on, deliberately, so it refuses rather
      // than quietly joining the two — see the note in the README section on
      // account linking. Without translating it here the user reads "Email is
      // already taken" on a login screen, which sounds like their account is
      // gone.
      if (/already taken/i.test(message)) {
        return NextResponse.redirect(appUrl(request, '/login?error=google_email_taken'));
      }

      return NextResponse.redirect(appUrl(request, '/login?error=google_failed'));
    }

    // The same gate the password login applies, for the same reason.
    const approval = await checkApproval(data.jwt, identity);

    if (!approval.ok) {
      console.error(`[google] approval refused: ${approval.error}`);
      return NextResponse.redirect(appUrl(request, '/login?error=not_approved'));
    }

    const response = NextResponse.redirect(appUrl(request, '/study'));
    response.cookies.set(sessionCookie(data.jwt));

    return response;
  } catch (err) {
    console.error('[google] callback error:', err);
    return NextResponse.redirect(appUrl(request, '/login?error=google_failed'));
  }
}
