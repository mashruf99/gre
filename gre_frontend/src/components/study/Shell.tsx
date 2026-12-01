'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LogOut, Minus, Moon, Plus, Settings, Sun, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { apiJson } from '@/lib/api';
import { BRAND_NAME } from '@/lib/brand';
import { ACCENTS, getAccent, getScale, isDark, setAccent, setDark, setScale, type Accent } from '@/lib/prefs';
import { longDate } from '@/lib/format';
import { streakOf } from '@/lib/words';
import { PasswordField } from '@/components/kit/PasswordField';
import { AmbientCanvas } from './AmbientCanvas';
import { JijiWidget, type JijiState } from './Jiji';
import { Modal } from '@/components/kit/Modal';
import { PaywallModal } from './PaywallModal';
import { useWs } from './Workspace';

const TABS = [
  { href: '/study', label: 'Word Deck', short: 'Deck', suit: '♠' },
  { href: '/vault', label: 'Learning progress', short: 'Progress', suit: '♦' },
  { href: '/quiz', label: 'Quiz', short: 'Quiz', suit: '♥' },
];

const LEAVE_QUIZ = 'Leave the quiz? Your answers so far will not be scored.';

/** A study minute counts when the tab is visible and something was tapped in the last two minutes. */
function useStudyClock(add: (s: number) => void) {
  // The callback changes every render; the clock must not restart with it.
  const addRef = useRef(add);
  useEffect(() => {
    addRef.current = add;
  }, [add]);
  useEffect(() => {
    let last = Date.now();
    const touch = () => {
      last = Date.now();
    };
    const events = ['pointerdown', 'keydown'] as const;
    events.forEach((e) => window.addEventListener(e, touch));
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && Date.now() - last < 120_000) addRef.current(60);
    }, 60_000);
    return () => {
      clearInterval(t);
      events.forEach((e) => window.removeEventListener(e, touch));
    };
  }, []);
}

export function Shell({ children }: { children: ReactNode }) {
  const ws = useWs();
  const { logout } = useAuth();
  const path = usePathname();
  const [settings, setSettings] = useState(false);
  const router = useRouter();
  // Shell only renders in the browser (behind the auth gate), so the DOM is there.
  const [dark, setDarkState] = useState(() => isDark());
  const [now] = useState(() => Date.now());
  const [jiji, setJiji] = useState<{ state: JijiState; message: string }>({
    state: 'IDLE',
    message: 'One word at a time. You have got this.',
  });

  useEffect(() => {
    const listen = (e: Event) => setJiji((e as CustomEvent).detail);
    window.addEventListener('jiji-status', listen);
    return () => window.removeEventListener('jiji-status', listen);
  }, []);

  useStudyClock(ws.addStudyTime);

  const tabs = ws.isAdmin ? [...TABS, { href: '/admin', label: 'Admin', short: 'Admin', suit: '⚙' }] : TABS;
  // A running quiz is lost on navigation, so leaving it asks first.
  const guard = (e: React.MouseEvent) => {
    if (ws.quizActive && !window.confirm(LEAVE_QUIZ)) e.preventDefault();
  };

  // Tell the student once when a payment has been approved.
  const lp = ws.lastPayment;
  useEffect(() => {
    if (lp?.status !== 'approved') return;
    const key = `gre_seen_payment_${lp.transactionId}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
    } catch {
      return;
    }
    toast.success(`Payment approved. Your pass is active until ${longDate(ws.profile.accessExpiresAt)}.`, { duration: 8000 });
  }, [lp?.status, lp?.transactionId, ws.profile.accessExpiresAt]);
  const streak = streakOf(ws.dailyLog);
  const daysLeft = ws.profile.accessExpiresAt
    ? Math.ceil((new Date(ws.profile.accessExpiresAt).getTime() - now) / 86400000)
    : null;

  const signOut = async () => {
    await ws.sync();
    await logout();
    router.replace('/login');
  };

  return (
    <>
      <AmbientCanvas />
      <div className="workspace-shell">
        <aside className="workspace-sidebar">
          <Link href="/study" className="brand">
            <span>♠</span>
            <div>
              {BRAND_NAME.split(' ').slice(0, -1).join(' ') || BRAND_NAME}
              <br />
              <b>{BRAND_NAME.split(' ').length > 1 ? BRAND_NAME.split(' ').slice(-1) : ''}</b>
            </div>
          </Link>
          <div className="sidebar-caption">YOUR STUDY TABLE</div>
          <nav>
            {tabs.map((t) => (
              <Link key={t.href} href={t.href} onClick={guard} className={`sidebar-link ${path === t.href ? 'active' : ''}`} aria-current={path === t.href ? 'page' : undefined}>
                <span aria-hidden>{t.suit}</span>
                {t.label}
              </Link>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="mb-4 border-t pt-4">
              <p className="truncate text-xs text-muted-foreground">{ws.user.email}</p>
              <p className="mt-1 font-mono text-xs text-accent-bright">
                {ws.isOwner ? 'Owner' : ws.isAdmin ? 'Admin' : ws.isPaid ? `Pass until ${longDate(ws.profile.accessExpiresAt)}` : 'Free account'}
              </p>
            </div>
            <JijiWidget state={jiji.state} message={jiji.message} />
          </div>
        </aside>

        <div className="workspace-main">
          <div className="mobile-brand">
            <span>♠ {BRAND_NAME}</span>
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Account and settings" onClick={() => setSettings(true)}>
              <UserRound size={20} />
            </button>
          </div>
          <header className="utility-pills no-scrollbar">
            {!ws.isAdmin && lp?.status === 'pending' ? (
              <button type="button" className="utility-pill status-pill text-warning" onClick={ws.openPaywall}>
                ◷ Payment being verified
              </button>
            ) : !ws.isAdmin && lp?.status === 'rejected' && !ws.isPaid ? (
              <button type="button" className="utility-pill status-pill text-destructive" onClick={ws.openPaywall}>
                ✕ Payment not verified: fix it
              </button>
            ) : (
              !ws.isPaid && (
                <button type="button" className="utility-pill status-pill" onClick={ws.openPaywall}>
                  🔓 Unlock all words
                </button>
              )
            )}
            <span className="utility-pill">🔥 Streak: {streak}d</span>
            <label className="utility-pill">
              📅 Exam:
              <input
                aria-label="Exam date"
                type="date"
                min="2000-01-01"
                max="2100-12-31"
                value={ws.examDate}
                onChange={(e) => {
                  const v = e.target.value;
                  // Typing a year digit by digit passes through dates like 0002-…;
                  // only a real date in range is kept.
                  if (!v || (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '2000-01-01' && v <= '2100-12-31')) ws.setExamDate(v);
                }}
              />
            </label>
            <Link href="/vault" className="utility-pill" onClick={guard}>
              🏆 Mastered: {Object.keys(ws.mastered).length} / {ws.isPaid ? ws.totalWords : ws.freeWords.length}
            </Link>
            <button type="button" className="utility-pill desktop-only" onClick={() => setSettings(true)}>
              <Settings size={14} /> Settings
            </button>
            <button
              type="button"
              className="utility-pill desktop-only"
              aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              onClick={() => {
                setDark(!dark);
                setDarkState(!dark);
              }}
            >
              {dark ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            <button type="button" className="utility-pill desktop-only" onClick={signOut}>
              <LogOut size={14} /> Log out
            </button>
          </header>

          {!ws.isAdmin && ws.isPaid && daysLeft !== null && daysLeft <= 7 && (
            <div className="expiry-banner">
              Your pass expires in {daysLeft} {daysLeft === 1 ? 'day' : 'days'}.
              <button type="button" className="btn btn-outline btn-sm" onClick={ws.openPaywall}>
                Extend pass
              </button>
            </div>
          )}
          {!ws.isAdmin && !ws.isPaid && daysLeft !== null && daysLeft <= 0 && (
            <div className="expiry-banner">
              Your pass has expired. Your progress is safe — renew to keep studying every word.
              <button type="button" className="btn btn-outline btn-sm" onClick={ws.openPaywall}>
                Renew pass
              </button>
            </div>
          )}

          <main className="workspace-content">{children}</main>
        </div>
        <PaywallModal />
      </div>

      <nav className="mobile-nav" aria-label="Sections">
        {tabs.map((t) => (
          <Link key={t.href} href={t.href} onClick={guard} className={path === t.href ? 'active' : ''} aria-current={path === t.href ? 'page' : undefined}>
            <span aria-hidden>{t.suit}</span>
            <small>{t.short}</small>
          </Link>
        ))}
      </nav>

      {settings && (
        <SettingsDialog
          onClose={() => setSettings(false)}
          dark={dark}
          toggleDark={() => {
            setDark(!dark);
            setDarkState(!dark);
          }}
          signOut={signOut}
        />
      )}
    </>
  );
}

function SettingsDialog({
  onClose,
  dark,
  toggleDark,
  signOut,
}: {
  onClose: () => void;
  dark: boolean;
  toggleDark: () => void;
  signOut: () => Promise<void>;
}) {
  const ws = useWs();
  const google = ws.user.provider === 'google';
  const [accent, setAccentState] = useState<Accent>(() => getAccent());
  const [scale, setScaleState] = useState(() => getScale());
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next.length < 6) {
      toast.error('The new password needs at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      await apiJson('/user/change-password-custom', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: current, password: next, passwordConfirmation: next }),
      });
      toast.success('Password changed.');
      setCurrent('');
      setNext('');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Account and settings">
      <div className="text-sm">
        <p className="truncate font-semibold">{ws.user.email}</p>
        <p className="text-muted-foreground">
          {ws.isOwner ? 'Owner' : ws.isAdmin ? 'Admin' : ws.isPaid ? `Pass active until ${longDate(ws.profile.accessExpiresAt)}` : 'Free account'}
        </p>
      </div>
      <div className="flex items-center gap-3 text-sm">
        <span className="w-16 font-semibold">Theme</span>
        <button type="button" className="btn btn-outline btn-sm" onClick={toggleDark}>
          {dark ? <Sun size={14} /> : <Moon size={14} />} {dark ? 'Light mode' : 'Dark mode'}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="w-16 font-semibold">Accent</span>
        {ACCENTS.map((a) => (
          <button
            key={a}
            type="button"
            aria-label={`${a} accent`}
            aria-pressed={accent === a}
            title={a}
            className={`accent-dot accent-${a} ${accent === a ? 'selected' : ''}`}
            onClick={() => {
              setAccent(a);
              setAccentState(a);
            }}
          />
        ))}
      </div>
      <div className="flex items-center gap-3 text-sm">
        <span className="w-16 font-semibold">Text</span>
        <button type="button" className="btn btn-outline btn-icon btn-sm" aria-label="Smaller text" onClick={() => setScaleState(setScale(scale - 0.04))}>
          <Minus size={12} />
        </button>
        <span className="w-12 text-center font-mono">{Math.round(scale * 100)}%</span>
        <button type="button" className="btn btn-outline btn-icon btn-sm" aria-label="Larger text" onClick={() => setScaleState(setScale(scale + 0.04))}>
          <Plus size={12} />
        </button>
      </div>
      {google ? (
        <p className="border-t pt-4 text-sm text-muted-foreground">You sign in with Google, so there is no password to change here.</p>
      ) : (
        <form onSubmit={changePassword} className="flex flex-col gap-2 border-t pt-4">
          <h3 className="text-sm font-semibold">Change password</h3>
          <PasswordField autoComplete="current-password" placeholder="Current password" aria-label="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
          <PasswordField autoComplete="new-password" placeholder="New password (6+ characters)" aria-label="New password" value={next} onChange={(e) => setNext(e.target.value)} required />
          <button className="btn btn-primary self-start" disabled={busy}>
            {busy ? 'Saving…' : 'Change password'}
          </button>
        </form>
      )}
      <button type="button" className="btn btn-outline self-start" onClick={() => void signOut()}>
        <LogOut size={14} /> Log out
      </button>
    </Modal>
  );
}
