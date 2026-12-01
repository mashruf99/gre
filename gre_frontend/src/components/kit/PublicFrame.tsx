import Link from 'next/link';
import type { ReactNode } from 'react';
import { BRAND_NAME } from '@/lib/brand';

export function PublicHeader({ right }: { right?: ReactNode }) {
  return (
    <header className="public-header">
      <Link href="/" className="flex items-center gap-3 font-display text-xl font-bold">
        <span className="text-3xl text-accent-bright" aria-hidden>
          ♠
        </span>
        {BRAND_NAME}
      </Link>
      <div className="flex items-center gap-2">{right}</div>
    </header>
  );
}

/** Header plus a centred card — every sign-in, sign-up and account-email screen. */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="public-page">
      <PublicHeader />
      <div className="flex flex-1 items-start justify-center px-4 py-10 sm:items-center">
        <div className="auth-card">{children}</div>
      </div>
    </div>
  );
}
