import { NextRequest, NextResponse } from 'next/server';
import { API_URL, identityHeaders } from '@/lib/server/backend';

/**
 * GET /api/auth/confirm-email?token=…
 *
 * Exchanges a confirmation token for a confirmed account.
 *
 * This does not go through `backendFetch`, because Strapi answers a good
 * token with a 302 to the configured redirect page rather than with JSON.
 * The default fetch would follow that hop, land back on our own frontend and
 * return its HTML as a 200 — a success that would look identical to a
 * redirect loop or a mis-set redirect URL. `redirect: 'manual'` keeps the
 * 302 visible, so the status itself is the answer.
 *
 * The link in the email points here rather than at the API host so the
 * address people are asked to click carries our own domain.
 */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token');

  if (!token) {
    return NextResponse.json({ error: 'Missing confirmation token.' }, { status: 400 });
  }

  let res: Response;
  try {
    res = await fetch(
      `${API_URL}/api/auth/email-confirmation?confirmation=${encodeURIComponent(token)}`,
      { headers: identityHeaders(request), redirect: 'manual' }
    );
  } catch (err) {
    console.error('[confirm-email] backend unreachable:', err);
    return NextResponse.json(
      { error: 'Could not reach the server. Please try again.' },
      { status: 502 }
    );
  }

  // 302/303 is Strapi's success path; a 200 means it answered without
  // redirecting, which the plugin also does in some versions.
  if (res.status >= 300 && res.status < 400) {
    return NextResponse.json({ confirmed: true });
  }

  if (res.ok) {
    return NextResponse.json({ confirmed: true });
  }

  // 400 is Strapi's ValidationError for a token it does not recognise: the
  // one status that really does mean "this link is spent or never existed".
  if (res.status === 400) {
    return NextResponse.json(
      { error: 'This confirmation link is invalid or has already been used.' },
      { status: 400 }
    );
  }

  // Everything else — a 403 from a missing permission, a 429 from the rate
  // limiter, a 5xx — is not the link's fault, and saying it was is worse than
  // an error page: this route used to answer all of them with the sentence
  // above, so a missing Public grant in production read as "your link
  // expired" for every single user, and nothing pointed at the real cause.
  // The status is logged so it is findable, and 502 keeps it distinguishable
  // from a bad link on the client.
  console.error(`[confirm-email] backend answered ${res.status} — not a bad token`);
  return NextResponse.json(
    { error: 'We could not check your link right now. Please try again in a moment.' },
    { status: 502 }
  );
}
