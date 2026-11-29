'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { apiJson } from '@/lib/api';
import { Modal } from '@/components/kit/Modal';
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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^01[3-9]\d{8}$/.test(phone)) {
      toast.error('Enter the 11-digit number you sent from, starting with 01.');
      return;
    }
    if (trx.trim().length < 6) {
      toast.error('Enter the transaction ID from your wallet receipt.');
      return;
    }
    setBusy(true);
    try {
      await apiJson('/study/payments', {
        method: 'POST',
        body: JSON.stringify({ months, wallet, senderNumber: phone, transactionId: trx.trim() }),
      });
      toast.success('Payment submitted — verification pending.');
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
          ? 'Keep your winning hand going. New months start when your current pass ends.'
          : `The free hand covers ${ws.rules.openCards} cards. A pass opens all ${ws.totalWords} words, every letter and custom quizzes.`
      }
    >
      {!ws.isPaid && (
        <div className="trial-banner">
          🎁 Score {bonusScore}/{trialSize} or more on the free {Math.round(trialSeconds / 60)}-minute assessment to get{' '}
          <b>+1 month extra free</b> on any package.
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Link href="/quiz?trial=1" className="btn btn-primary btn-sm" onClick={ws.closePaywall}>
              Take the assessment →
            </Link>
            {ws.profile.trialQuizScore !== null && (
              <span className="font-mono text-xs">
                Last score: {ws.profile.trialQuizScore}/{trialSize}
              </span>
            )}
          </div>
        </div>
      )}

      {ws.pendingPayment && (
        <p className="alert" style={{ borderColor: 'var(--warning)', color: 'var(--warning)' }}>
          ◷ Verification pending — we’re checking your payment. Your pass starts as soon as it is approved.
        </p>
      )}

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
            {p.best && <span className="text-[9px] text-primary">BEST VALUE</span>}
            <span className="text-xs">{p.label}</span>
            <span className="font-mono text-xl">{p.bdt}৳</span>
            {bonus && <span className="text-[10px] text-success">+1 = {p.months + 1} months</span>}
          </button>
        ))}
      </div>
      {bonus && (
        <p className="text-xs text-success">
          🎉 Assessment bonus: {sel.months} + 1 = {sel.months + 1} months for {sel.bdt} BDT
        </p>
      )}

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
            <span className="text-[10px] text-foreground">{WALLET_LABEL[w] ?? w}</span>
          </button>
        ))}
      </div>

      <div className="border-y py-4 text-center">
        <p className="text-xs text-muted-foreground">Send Money (personal) · {sel.bdt} BDT</p>
        <button
          type="button"
          className="btn btn-ghost mt-1 font-mono text-xl text-primary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(ws.walletNumber);
              toast.success('Number copied');
            } catch {
              toast.error('Copy unavailable — please copy the number by hand.');
            }
          }}
        >
          {ws.walletNumber}
          <Copy size={16} />
        </button>
        <p className="mt-1 text-[10px] text-muted-foreground">
          Send to this number with {WALLET_LABEL[wallet] ?? wallet}, then enter the details below.
        </p>
      </div>

      <form onSubmit={submit} className="flex flex-col gap-2">
        <input
          className="field"
          aria-label="Sender mobile number"
          inputMode="numeric"
          maxLength={11}
          placeholder="Sender mobile number (11 digits)"
          value={phone}
          onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
        />
        <input
          className="field"
          aria-label="Transaction ID"
          placeholder="Transaction ID (TrxID)"
          value={trx}
          onChange={(e) => setTrx(e.target.value.replace(/\s/g, ''))}
        />
        <button className="btn btn-primary btn-lg" disabled={busy || ws.pendingPayment}>
          {busy ? 'Submitting…' : ws.pendingPayment ? 'Verification pending' : `Submit ${sel.bdt} BDT payment`}
        </button>
      </form>
    </Modal>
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
