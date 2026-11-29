'use client';

import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';

/** Signed-in visitors go straight back to their deck. */
export function LandingCta({ size = 'lg' }: { size?: 'lg' | 'sm' }) {
  const { user, loading } = useAuth();
  const cls = size === 'lg' ? 'btn btn-primary btn-lg' : 'btn btn-primary btn-sm';
  if (!loading && user) {
    return (
      <Link href="/study" className={cls}>
        Open your deck →
      </Link>
    );
  }
  return (
    <>
      {size === 'sm' && (
        <Link href="/login" className="btn btn-ghost btn-sm">
          Log in
        </Link>
      )}
      <Link href="/signup" className={cls}>
        {size === 'lg' ? 'Start free' : 'Sign up'}
      </Link>
    </>
  );
}
