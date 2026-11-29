'use client';

/**
 * The Google sign-in button, and the plain-English version of everything that
 * can go wrong on the way back.
 *
 * One component for both the login and signup screens, because with an OAuth
 * provider there is no difference between the two: /api/connect/google logs
 * you in if the account exists and creates it if it does not. The label says
 * "Continue with" rather than "Log in with" for exactly that reason.
 *
 * ── The mark ──
 * Google's branding guidelines require their own mark, in their own four
 * colours, at 18x18 inside a button of this height, and they ask that it is
 * not recoloured, rotated or redrawn. It is inlined as SVG rather than loaded
 * from Google's CDN so that the login page makes no third-party request —
 * the privacy policy says there are no tracking scripts, and an image
 * fetched from a Google domain on page load is a request to Google whether
 * or not anyone calls it tracking.
 *
 * ── Why the button can be absent ──
 * NEXT_PUBLIC_GOOGLE_AUTH gates it. The backend keeps the provider disabled
 * until it has a client id and secret, and a button that always renders would
 * send people to an error page whenever those are missing — in local
 * development, most of the time. The flag has to be set on the frontend and
 * the credentials on the backend; that is two places, deliberately, because
 * the alternative is the frontend asking the backend on every page load
 * whether a button should exist.
 */

export const GOOGLE_AUTH_ENABLED = process.env.NEXT_PUBLIC_GOOGLE_AUTH === '1';

/**
 * The `?error=` codes our callback route can send back, in words a student
 * can act on.
 *
 * The codes are ours, not Strapi's. The callback translates the backend's
 * wording into one of these precisely so that a plugin string we do not
 * control — "Email is already taken" — never lands on a login screen looking
 * like an accusation.
 */
const MESSAGES: Record<string, string> = {
  google_denied: 'Google sign-in was cancelled.',
  google_failed: 'Google sign-in did not complete. Please try again.',
  google_email_taken:
    'That email address already has a password account here. Log in with your password instead.',
  not_approved: 'Your account is not approved yet.',
};

export function authErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null;
  return MESSAGES[code] ?? 'Sign-in did not complete. Please try again.';
}

export function GoogleButton({ label = 'Continue with Google' }: { label?: string }) {
  if (!GOOGLE_AUTH_ENABLED) return null;

  return (
    <>
      <div className="flex items-center gap-3 my-4">
        <span className="h-px flex-1 bg-[var(--border)]" />
        <span className="text-xs text-muted-foreground">or</span>
        <span className="h-px flex-1 bg-[var(--border)]" />
      </div>

      {/*
        A link, not a button with an onClick. The OAuth round trip is a
        top-level navigation out of the app and back; fetching it would just
        get the redirect to Google and have nowhere to put the consent screen.
      */}
      <a
        href="/api/auth/google/start"
        className="btn btn-outline w-full"
      >
        <GoogleMark />
        {label}
      </a>
    </>
  );
}

/**
 * Google's "G", at the 18px they specify for a button this tall.
 *
 * `aria-hidden` and `focusable="false"`: the link's own text already says
 * "Continue with Google", so announcing the logo as well would read the word
 * Google twice to a screen reader. The four paths keep their own fills in
 * both themes — this mark is not ours to restyle for dark mode.
 */
function GoogleMark() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
      className="shrink-0"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}
