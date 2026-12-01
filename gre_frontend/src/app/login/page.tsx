'use client';

import { Suspense, useState } from 'react';
import { PasswordField } from '@/components/kit/PasswordField';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import PublicOnlyRoute from '@/components/auth/PublicOnlyRoute';
import { GoogleButton, authErrorMessage } from '@/components/auth/GoogleSignIn';
import { AuthFrame } from '@/components/kit/PublicFrame';

function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  // Set when the login was refused only because the address is unconfirmed,
  // so the screen can offer a fresh confirmation link.
  const [needsVerification, setNeedsVerification] = useState(false);
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const { refetch } = useAuth();

  // Google sign-in fails mid-redirect, so it reports back as ?error= here.
  const params = useSearchParams();
  const redirectError = authErrorMessage(params.get('error'));
  // Back to where an expired session left off; only same-site paths.
  const nextParam = params.get('next') ?? '';
  const next = /^\/(?!\/)[\w\-/?=&%.]*$/.test(nextParam) ? nextParam : '/study';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNeedsVerification(false);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        const message = data.error || 'Login failed';
        setNeedsVerification(/not confirmed/i.test(message));
        setError(message);
        setLoading(false);
        return;
      }
      await refetch();
      router.push(next);
    } catch {
      setError('Something went wrong. Please try again.');
      setLoading(false);
    }
  };

  return (
    <AuthFrame>
      <h1>Welcome back</h1>
      <p className="mb-6 mt-1 text-sm text-muted-foreground">Log in to pick up your deck where you left it.</p>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div>
          <label className="label" htmlFor="email">
            Email
          </label>
          <input id="email" className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <div className="flex items-baseline justify-between">
            <label className="label" htmlFor="password">
              Password
            </label>
            <Link href="/forgot-password" className="text-xs text-muted-foreground hover:underline">
              Forgot password?
            </Link>
          </div>
          <PasswordField id="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {(error || redirectError) && (
          <p className="alert alert-error" role="alert">
            {error || redirectError}
          </p>
        )}
        {needsVerification && (
          <Link href={`/verify-email?email=${encodeURIComponent(email)}`} className="text-link text-sm">
            Send the confirmation link again
          </Link>
        )}
        <button className="btn btn-primary btn-lg" disabled={loading}>
          {loading ? 'Logging in…' : 'Log in'}
        </button>
      </form>
      <GoogleButton />
      <p className="mt-5 text-sm text-muted-foreground">
        New here?{' '}
        <Link href="/signup" className="text-link">
          Create a free account
        </Link>
      </p>
    </AuthFrame>
  );
}

export default function LoginPage() {
  return (
    <PublicOnlyRoute>
      <Suspense fallback={null}>
        <LoginForm />
      </Suspense>
    </PublicOnlyRoute>
  );
}
