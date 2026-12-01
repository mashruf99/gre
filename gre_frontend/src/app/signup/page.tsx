'use client';

import { useState } from 'react';
import { PasswordField } from '@/components/kit/PasswordField';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import PublicOnlyRoute from '@/components/auth/PublicOnlyRoute';
import { GoogleButton } from '@/components/auth/GoogleSignIn';
import { AuthFrame } from '@/components/kit/PublicFrame';

function SignupForm() {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const { refetch } = useAuth();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/signup-free', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Signup failed. Please try again.');
        setLoading(false);
        return;
      }
      // With email confirmation on there is no session yet: go check the inbox.
      if (data.requiresVerification) {
        router.push(`/verify-email?email=${encodeURIComponent(email)}`);
        return;
      }
      await refetch();
      router.push('/study');
    } catch {
      setError('Something went wrong. Please try again.');
      setLoading(false);
    }
  };

  return (
    <AuthFrame>
      <h1>Create your account</h1>
      <p className="mb-6 mt-1 text-sm text-muted-foreground">Free to start: study the free cards and take the free test.</p>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div>
          <label className="label" htmlFor="username">
            Username
          </label>
          <input
            id="username"
            className="field"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            required
            minLength={3}
            maxLength={30}
            aria-describedby="username-hint"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <p id="username-hint" className="mt-1 text-xs text-muted-foreground">
            At least 3 characters, and not already taken. You sign in with your email, not this.
          </p>
        </div>
        <div>
          <label className="label" htmlFor="email">
            Email
          </label>
          <input id="email" className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="password">
            Password
          </label>
          <PasswordField id="password" autoComplete="new-password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
          <p className="mt-1 text-xs text-muted-foreground">At least 6 characters.</p>
        </div>
        {error && (
          <p className="alert alert-error" role="alert">
            {error}
          </p>
        )}
        <button className="btn btn-primary btn-lg" disabled={loading}>
          {loading ? 'Creating account…' : 'Create account'}
        </button>
      </form>
      <GoogleButton />
      <p className="mt-5 text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link href="/login" className="text-link">
          Log in
        </Link>
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        By signing up you agree to our{' '}
        <Link href="/privacy" className="underline">
          privacy policy
        </Link>
        .
      </p>
    </AuthFrame>
  );
}

export default function SignupPage() {
  return (
    <PublicOnlyRoute>
      <SignupForm />
    </PublicOnlyRoute>
  );
}
