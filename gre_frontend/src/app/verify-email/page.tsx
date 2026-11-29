'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { PublicHeader } from '@/components/kit/PublicFrame';

/**
 * One page, four states:
 *
 *   ?token=…      the link from the email — exchange it, then say what happened
 *   ?confirmed=1  Strapi handled it itself and redirected here
 *   ?email=…      just signed up; nothing to do but go and look in the inbox
 *   (bare)        someone navigated here directly; let them ask for a link
 *
 * Keeping these together rather than splitting into /verify-email/done and
 * friends means the "link expired" case can offer the resend form in place,
 * instead of bouncing the user to a third page to start over.
 */
type Phase = 'checking' | 'confirmed' | 'invalid' | 'error' | 'awaiting';

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="public-page">
      <PublicHeader />
      <div className="flex items-center justify-center px-4 py-16">
        <div className="auth-card">
          {children}
        </div>
      </div>
    </div>
  );
}

function Title({ children }: { children: React.ReactNode }) {
  return (
    <h1 className="font-display text-2xl font-bold mb-2 ">{children}</h1>
  );
}

function VerifyEmailInner() {
  const params = useSearchParams();
  const token = params.get('token');
  const alreadyConfirmed = params.get('confirmed') === '1';
  const signedUpAs = params.get('email') ?? '';

  const [phase, setPhase] = useState<Phase>(
    token ? 'checking' : alreadyConfirmed ? 'confirmed' : 'awaiting'
  );

  const [resendTo, setResendTo] = useState(signedUpAs);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const [resendError, setResendError] = useState('');

  /**
   * A confirmation token works exactly once, so this must fire exactly once
   * per attempt. In development React runs every effect twice; the first call
   * confirmed the account and the second was refused, and the page showed the
   * second answer — "that link did not work" for an account that had just
   * been confirmed. The ref makes the second run a no-op. There is
   * deliberately no `cancelled` flag: it would discard the first (and only)
   * answer when the effect is torn down and re-run.
   */
  const [attempt, setAttempt] = useState(0);
  const startedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!token) return;

    const key = `${token}:${attempt}`;
    if (startedFor.current === key) return;
    startedFor.current = key;

    (async () => {
      try {
        const res = await fetch(`/api/auth/confirm-email?token=${encodeURIComponent(token)}`);
        // Only a 400 means the link itself is bad. A 502 means the check never
        // happened and the token is still good, so it must not be reported
        // as an expired link.
        setPhase(res.ok ? 'confirmed' : res.status === 400 ? 'invalid' : 'error');
      } catch {
        setPhase('error');
      }
    })();
  }, [token, attempt]);

  const retry = () => {
    setPhase('checking');
    setAttempt((n) => n + 1);
  };

  const resend = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setResendError('');
      setResending(true);

      try {
        const res = await fetch('/api/proxy/auth/send-email-confirmation', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: resendTo }),
        });

        // Like the reset flow, a wrong address must not be distinguishable
        // from a right one, or this becomes a way to test which emails are
        // registered. Only a server fault is worth reporting.
        if (res.status >= 500) {
          setResendError('Something went wrong. Please try again.');
        } else {
          setResent(true);
        }
      } catch {
        setResendError('Something went wrong. Please try again.');
      } finally {
        setResending(false);
      }
    },
    [resendTo]
  );

  if (phase === 'checking') {
    return (
      <Card>
        <Title>Confirming…</Title>
        <p className="text-sm text-muted-foreground">
          One moment while we check your link.
        </p>
      </Card>
    );
  }

  if (phase === 'confirmed') {
    return (
      <Card>
        <Title>Email confirmed</Title>
        <p className="text-sm text-muted-foreground mb-6">
          Your address is verified. You can log in now.
        </p>
        <Link
          href="/login"
          className="btn btn-primary"
        >
          Log in
        </Link>
      </Card>
    );
  }

  if (phase === 'error') {
    return (
      <Card>
        <Title>We could not check your link</Title>
        <p className="text-sm text-muted-foreground mb-6">
          Something went wrong on our side. Your link has not been used up — try
          again in a moment.
        </p>
        <button
          type="button"
          onClick={retry}
          className="btn btn-primary"
        >
          Try again
        </button>
        <p className="text-sm mt-4 text-muted-foreground">
          <Link href="/login" className="underline ">
            Back to login
          </Link>
        </p>
      </Card>
    );
  }

  const expired = phase === 'invalid';

  return (
    <Card>
      <Title>{expired ? 'That link did not work' : 'Check your email'}</Title>

      {resent ? (
        <p className="text-sm text-muted-foreground mb-6">
          If that address has an account waiting to be confirmed, a new link is on its
          way. It can take a minute — check your spam folder too.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground mb-6">
            {expired
              ? 'Confirmation links work once, and only the newest email\'s link works. If you already clicked one, your address may be confirmed — try logging in. Otherwise enter your address and we will send a fresh link.'
              : signedUpAs
                ? `We sent a confirmation link to ${signedUpAs}. Click it and you can log in. Check your spam folder if it is not there.`
                : 'Enter the address you signed up with and we will send the confirmation link again.'}
          </p>

          <form onSubmit={resend} className="flex flex-col gap-4">
            <div>
              <label className="block text-sm font-medium mb-1 ">
                Email
              </label>
              <input
                type="email"
                required
                value={resendTo}
                onChange={(e) => setResendTo(e.target.value)}
                className="field"
              />
            </div>

            {resendError && (
              <p className="text-destructive text-sm">{resendError}</p>
            )}

            <button
              type="submit"
              disabled={resending}
              className="btn btn-primary"
            >
              {resending ? 'Sending…' : 'Send the link again'}
            </button>
          </form>
        </>
      )}

      <p className="text-sm mt-4 text-muted-foreground">
        <Link href="/login" className="underline ">
          Back to login
        </Link>
      </p>
    </Card>
  );
}

export default function VerifyEmailPage() {
  // useSearchParams needs a Suspense boundary to prerender.
  return (
    <Suspense
      fallback={
        <Card>
          <Title>Loading…</Title>
        </Card>
      }
    >
      <VerifyEmailInner />
    </Suspense>
  );
}
