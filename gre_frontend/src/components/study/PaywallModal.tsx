'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { apiJson } from '@/lib/api';
import { Modal } from '@/components/kit/Modal';
import { asciiDigits, longDate, shortDateTime } from '@/lib/format';
import { useWs } from './Workspace';

const WALLET_LABEL: Record<string, string> = { bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket', upay: 'Upay' };

export function PaywallModal() {
  const ws = useWs();
  const best = ws.plans.find((p) => p.best) ?? ws.plans[ws.plans.length - 1];
  const [months, setMonths] = useState(best?.months ?? 1);
  const [wallet, setWallet] = useState(ws.wallets[0] ?? 'bkash');
  const [phone, setPhone] = useState('');
  const [trx, setTrx] = useState('');
  const [busy, setBusy] = useState(false);

  if (ws.isAdmin) return null;
  const sel = ws.plans.find((p) => p.months === months) ?? best;
  if (!sel) return null;
  const bonus = ws.profile.earnedBonusMonth;
  const { trialSize, trialSeconds, bonusScore } = ws.rules;
  const last = ws.lastPayment;
  const walletName = WALLET_LABEL[wallet] ?? wallet;
  // Rocket account numbers carry one extra check digit.
  const phoneOk = wallet === 'rocket' ? /^01[3-9]\d{8}\d?$/.test(phone) : /^01[3-9]\d{8}$/.test(phone);

  const copy = async (value: string, what: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${what} copied`);
    } catch {
      toast.error('Copy is not available here. Please copy it by hand.');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneOk) {
      toast.error(
        wallet === 'rocket'
          ? 'Enter the Rocket number you sent from (11 or 12 digits, starting with 01).'
          : 'Enter the 11-digit number you sent from, starting with 01.'
      );
      return;
    }
    if (trx.trim().length < 6) {
      toast.error('Enter the transaction ID (TrxID) from your payment SMS.');
      return;
    }
    setBusy(true);
    try {
      await apiJson('/study/payments', {
        method: 'POST',
        body: JSON.stringify({ months, wallet, senderNumber: phone, transactionId: trx.trim() }),
      });
      toast.success('Payment submitted. We will verify it and start your pass.');
      setPhone('');
      setTrx('');
      await ws.reload();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={ws.paywallOpen}
      onClose={ws.closePaywall}
      wide
      title={ws.isPaid ? 'Extend your pass' : 'Unlock every word'}
      description={
        ws.isPaid
          ? `Your pass runs until ${longDate(ws.profile.accessExpiresAt)}. New months are added after that date.`
          : `Free accounts study ${ws.rules.openCards} cards. A pass opens all ${ws.totalWords} words, every letter and every quiz.`
      }
    >
      {last?.status === 'pending' && (
        <div className="alert alert-warn" role="status">
          <b>◷ Payment being verified</b>
          <span className="block">
            {last.amount}৳ by {WALLET_LABEL[last.wallet] ?? last.wallet}, TrxID <span className="font-mono">{last.transactionId}</span>, sent{' '}
            {shortDateTime(last.submittedAt)}. Your pass starts as soon as it is approved, usually within a few hours.
          </span>
        </div>
      )}
      {last?.status === 'rejected' && (
        <div className="alert alert-error" role="status">
          <b>✕ Your last payment could not be verified</b>
          <span className="block">
            TrxID <span className="font-mono">{last.transactionId}</span>
            {last.rejectionReason ? `: ${last.rejectionReason}` : ''}. Check the TrxID in your payment SMS and submit again below.
          </span>
        </div>
      )}

      {!ws.isPaid && !last && (
        <div className="trial-banner">
          🎁 Score {bonusScore}/{trialSize} or more on the free {Math.round(trialSeconds / 60)}-minute test and your first package gets{' '}
          <b>one extra month free</b>.
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Link href="/quiz?trial=1" className="btn btn-primary btn-sm" onClick={ws.closePaywall}>
              Take the free test →
            </Link>
            {ws.profile.trialQuizScore !== null && (
              <span className="font-mono text-xs">
                Best score: {ws.profile.trialQuizScore}/{trialSize}
              </span>
            )}
          </div>
        </div>
      )}

      <Step n={1} title="Choose a package">
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Package">
          {ws.plans.map((p) => (
            <button
              key={p.months}
              type="button"
              role="radio"
              aria-checked={months === p.months}
              className={`btn btn-outline h-auto min-h-24 flex-col px-2 py-3 ${months === p.months ? 'border-primary! bg-[var(--accent-soft)]!' : ''}`}
              onClick={() => setMonths(p.months)}
            >
              {p.best && <span className="text-xs font-semibold text-[var(--accent-bright)]">Best value</span>}
              <span className="text-sm">{p.label}</span>
              <span className="font-mono text-xl">{p.bdt}৳</span>
              {bonus && <span className="text-xs text-success">+1 free = {p.months + 1} months</span>}
            </button>
          ))}
        </div>
        {bonus && <p className="text-sm text-success">🎉 Test bonus: you get {sel.months + 1} months for {sel.bdt}৳.</p>}
      </Step>

      <Step n={2} title="Choose your wallet">
        <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Wallet">
          {ws.wallets.map((w) => (
            <button
              key={w}
              type="button"
              role="radio"
              aria-checked={wallet === w}
              className={`btn btn-outline wallet-card wallet-${w} ${wallet === w ? 'border-primary! bg-[var(--accent-soft)]!' : ''}`}
              onClick={() => setWallet(w)}
            >
              <WalletLogo wallet={w} />
              <span className="text-xs text-foreground">{WALLET_LABEL[w] ?? w}</span>
            </button>
          ))}
        </div>
      </Step>

      <Step n={3} title={`Send ${sel.bdt}৳ with ${walletName}`}>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>
            Open the {walletName} app and choose <b className="text-foreground">Send Money</b> (not Payment or Cash Out).
          </li>
          <li>Send exactly the amount below to this number.</li>
          <li>Keep the SMS: it has the transaction ID (TrxID) you need in step 4.</li>
        </ol>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <button type="button" className="btn btn-outline h-auto min-w-0 flex-col py-2" onClick={() => copy(ws.walletNumber, 'Number')}>
            <span className="text-xs text-muted-foreground">Number</span>
            <span className="flex items-center gap-2 font-mono text-base text-[var(--accent-bright)] sm:text-lg">
              {ws.walletNumber}
              <Copy size={16} aria-hidden />
            </span>
          </button>
          <button type="button" className="btn btn-outline h-auto flex-col px-4 py-2" onClick={() => copy(String(sel.bdt), 'Amount')}>
            <span className="text-xs text-muted-foreground">Amount</span>
            <span className="flex items-center gap-2 font-mono text-lg text-[var(--accent-bright)]">
              {sel.bdt}৳
              <Copy size={16} aria-hidden />
            </span>
          </button>
        </div>
      </Step>

      <Step n={4} title="Tell us about the payment">
        <form onSubmit={submit} className="flex flex-col gap-2">
          <label className="text-sm" htmlFor="pay-phone">
            The number you sent from
          </label>
          <input
            id="pay-phone"
            className="field"
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            maxLength={wallet === 'rocket' ? 12 : 11}
            placeholder={wallet === 'rocket' ? '01XXXXXXXXX or 01XXXXXXXXXX' : '01XXXXXXXXX'}
            value={phone}
            onChange={(e) => setPhone(asciiDigits(e.target.value).replace(/\D/g, ''))}
          />
          <label className="text-sm" htmlFor="pay-trx">
            Transaction ID (TrxID)
          </label>
          <input
            id="pay-trx"
            className="field font-mono uppercase"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder="e.g. 9BG7XK2QPL"
            value={trx}
            onChange={(e) => setTrx(asciiDigits(e.target.value).replace(/[^0-9a-z]/gi, '').toUpperCase())}
          />
          <p className="text-xs text-muted-foreground">The TrxID is in the confirmation SMS from {walletName}, and in the app&apos;s transaction history.</p>
          <button className="btn btn-primary btn-lg" disabled={busy || ws.pendingPayment}>
            {busy ? 'Submitting…' : ws.pendingPayment ? 'Waiting for verification' : `Submit ${sel.bdt}৳ payment`}
          </button>
        </form>
      </Step>

      <p className="text-center text-xs text-muted-foreground">
        We check every payment by hand, usually within a few hours.
        {ws.support && <> Need help? {ws.support}</>}
      </p>
    </Modal>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-label={`Step ${n}: ${title}`}>
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span className="grid size-6 place-items-center rounded-full bg-[var(--accent-soft)] font-mono text-xs text-[var(--accent-bright)]">{n}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function WalletLogo({ wallet }: { wallet: string }) {
  return (
    <svg viewBox="0 0 40 32" aria-hidden>
      {wallet === 'bkash' ? (
        <>
          <path d="M3 6L22 11L15 23ZM22 11L36 2L27 19ZM15 23L27 19L20 30ZM3 6L10 2L22 11Z" />
          <path d="M27 19L37 15L33 24Z" />
        </>
      ) : wallet === 'nagad' ? (
        <>
          <path d="M20 0C34 13 38 22 29 29C21 36 7 28 9 19C10 13 17 11 20 0ZM19 12C19 21 11 22 16 27C21 33 29 27 27 21Z" />
          <path d="M2 14Q13 4 22 9L18 12Q8 11 2 19Z" />
        </>
      ) : wallet === 'rocket' ? (
        <>
          <path d="M16 25C11 13 22 3 34 1C36 14 28 24 16 25ZM8 12L17 11L13 23L4 22ZM18 27L29 19L30 29L20 32Z" />
          <circle cx="27" cy="10" r="3" fill="var(--card)" />
          <path d="M12 26L4 31L8 23Z" />
        </>
      ) : (
        <>
          <path d="M4 6H12V19Q12 26 20 26Q28 26 28 19V6H36V20Q36 33 20 33Q4 33 4 20Z" />
          <path d="M15 0H25V18H15Z" fill="var(--wallet-upay-secondary)" />
        </>
      )}
    </svg>
  );
}
