'use client';

import { useState } from 'react';
import Link from 'next/link';
import PublicOnlyRoute from '@/components/auth/PublicOnlyRoute';
import { PublicHeader } from '@/components/kit/PublicFrame';

function ForgotForm() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/proxy/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });

      // Strapi returns { ok: true } even for unknown emails (security).
      // Only show a real error on network/server failures.
      if (res.status === 429) {
        setError('Too many requests. Please wait a few minutes and try again.');
        setLoading(false);
        return;
      }
      if (!res.ok && res.status >= 500) {
        setError('Something went wrong. Please try again.');
        setLoading(false);
        return;
      }

      setSubmitted(true);
    } catch {
      setError('Something went wrong. Please try again.');
      setLoading(false);
    }
  };

  return (
    <div className="public-page">
      <PublicHeader />

      <div className="flex items-center justify-center px-4 py-16">
        <div className="auth-card">
          {submitted ? (
            <>
              <h1 className="font-display text-2xl font-bold mb-3 ">
                Check your email
              </h1>
              <p className="text-sm text-muted-foreground mb-6">
                If an account with <strong>{email}</strong> exists, we&apos;ve sent
                a link to reset your password. Check your inbox and spam folder.
              </p>
              <Link
                href="/login"
                className="btn btn-primary"
              >
                Back to login
              </Link>
            </>
          ) : (
            <>
              <h1 className="font-display text-2xl font-bold mb-1 ">
                Forgot password?
              </h1>
              <p className="text-sm text-muted-foreground mb-6">
                Enter your email and we&apos;ll send you a reset link.
              </p>

              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1 ">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="field"
                  />
                </div>

                {error && (
                  <p className="text-destructive text-sm">{error}</p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="btn btn-primary"
                >
                  {loading ? 'Sending…' : 'Send reset link'}
                </button>
              </form>

              <p className="text-sm mt-4 text-muted-foreground">
                Remembered it?{' '}
                <Link href="/login" className="underline ">
                  Log in
                </Link>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ForgotPasswordPage() {
  return (
    <PublicOnlyRoute>
      <ForgotForm />
    </PublicOnlyRoute>
  );
}
