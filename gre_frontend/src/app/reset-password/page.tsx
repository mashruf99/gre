'use client';

import { Suspense, useState } from 'react';
import { PasswordField } from '@/components/kit/PasswordField';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import PublicOnlyRoute from '@/components/auth/PublicOnlyRoute';
import { PublicHeader } from '@/components/kit/PublicFrame';

function ResetForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const code = searchParams.get('code');

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  // Invalid or missing token
  if (!code) {
    return (
      <div className="auth-card">
        <h1 className="font-display text-2xl font-bold mb-3 ">
          Invalid link
        </h1>
        <p className="text-sm text-muted-foreground mb-6">
          This password reset link is invalid or expired. Please request a new one.
        </p>
        <Link
          href="/forgot-password"
          className="btn btn-primary"
        >
          Request a new link
        </Link>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/proxy/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          password,
          passwordConfirmation: confirm,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error?.message || 'Could not reset password. The link may have expired.');
        setLoading(false);
        return;
      }

      setSuccess(true);
      setLoading(false);

      // Redirect to login after a short delay
      setTimeout(() => router.push('/login'), 2000);
    } catch {
      setError('Something went wrong. Please try again.');
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="auth-card text-center">
        <div className="mx-auto mb-4 h-12 w-12 rounded-full bg-[var(--accent-soft)] flex items-center justify-center">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-6 w-6 text-success"
          >
            <path d="M20 6 9 17l-5-5" />
          </svg>
        </div>
        <h1 className="text-xl font-semibold mb-3 ">
          Password reset
        </h1>
        <p className="text-sm text-muted-foreground mb-6">
          Your password has been updated. Redirecting to login…
        </p>
        <Link
          href="/login"
          className="btn btn-primary"
        >
          Go to login now
        </Link>
      </div>
    );
  }

  return (
    <div className="auth-card">
      <h1 className="font-display text-2xl font-bold mb-1 ">
        Set new password
      </h1>
      <p className="text-sm text-muted-foreground mb-6">
        Choose a new password for your account.
      </p>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <label className="block text-sm font-medium mb-1 ">
            New password
          </label>
          <PasswordField
            autoComplete="new-password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <p className="text-xs text-muted-foreground mt-1">
            At least 6 characters.
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium mb-1 ">
            Confirm password
          </label>
          <PasswordField
            autoComplete="new-password"
            required
            minLength={6}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </div>





        {error && (
          <div className="text-sm">
            <p className="text-destructive mb-2">{error}</p>
            <Link
              href="/forgot-password"
              className="text-muted-foreground underline"
            >
              Request a new link →
            </Link>
          </div>
        )}



        <button
          type="submit"
          disabled={loading}
          className="btn btn-primary"
        >
          {loading ? 'Resetting…' : 'Reset password'}
        </button>
      </form>

      <p className="text-sm mt-4 text-muted-foreground">
        <Link href="/login" className="underline ">
          Back to login
        </Link>
      </p>
    </div>
  );
}

function ResetFormWrapper() {
  return (
    <div className="public-page">
      <PublicHeader />
      <div className="flex items-center justify-center px-4 py-16">
        <Suspense
          fallback={
            <div className="auth-card text-center text-muted-foreground">
              Loading…
            </div>
          }
        >
          <ResetForm />
        </Suspense>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <PublicOnlyRoute>
      <ResetFormWrapper />
    </PublicOnlyRoute>
  );
}
