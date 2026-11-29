import { NextResponse } from 'next/server';
import { API_URL } from '@/lib/server/backend';

/**
 * GET /api/auth/google/start
 *
 * Sends the browser to Strapi's OAuth entry point.
 *
 * This exists so the button can be an ordinary link to our own origin. The
 * alternative is putting the backend's URL in the markup, which would undo
 * the reason API_URL lost its NEXT_PUBLIC_ prefix: the backend origin stays
 * out of the browser bundle. It also means the address the user is sent to
 * can change — a new api subdomain, say — without the frontend being rebuilt.
 *
 * A plain redirect, not a fetch: the OAuth round trip has to happen in the
 * user's own browser, because Google needs to show them a consent screen and
 * Strapi needs to put its CSRF state in their session cookie.
 */
export async function GET() {
  return NextResponse.redirect(`${API_URL}/api/connect/google`, 302);
}
