'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiJson } from '@/lib/api';
import { useWs } from '@/components/study/Workspace';
import { Chips, Pager, time, useConfirm, useDebounced, type Paged } from './shared';

type Payment = {
  id: string;
  email: string;
  amount: number;
  baseMonths: number;
  bonusMonths: number;
  totalMonths: number;
  wallet: string;
  senderNumber: string;
  transactionId: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  flags: string[];
};
type Status = 'pending' | 'approved' | 'rejected' | 'all';

const REJECT_REASONS = [
  'TrxID not found',
  'Amount does not match the package',
  'Sent with Payment or Cash Out, not Send Money',
  'Sent to the wrong number',
  'Duplicate payment',
];

export function Payments({ onPending }: { onPending: (n: number) => void }) {
  const ws = useWs();
  const [status, setStatus] = useState<Status>('pending');
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<(Paged & { payments: Payment[]; pending: number }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, ask] = useConfirm();

  const load = useCallback(async () => {
    try {
      const d = await apiJson<Paged & { payments: Payment[]; pending: number }>(
        `/study/admin/payments?status=${status}&page=${page}&q=${encodeURIComponent(q)}`
      );
      setData(d);
      onPending(d.pending);
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [status, page, q, onPending]);

  useEffect(() => {
    // Data fetch; state is only set after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const act = async (p: Payment, approve: boolean) => {
    const reason = await ask(
      approve
        ? {
            title: 'Approve this payment?',
            confirm: `Approve · add ${p.totalMonths} month${p.totalMonths > 1 ? 's' : ''}`,
            body: (
              <>
                <p>
                  <b>{p.amount}৳</b> by {p.wallet} from <span className="font-mono">{p.senderNumber}</span>, TrxID{' '}
                  <span className="font-mono">{p.transactionId}</span>.
                </p>
                <p className="mt-2">
                  {p.email} gets {p.totalMonths} month{p.totalMonths > 1 ? 's' : ''} added to their pass and an email. Check the TrxID in the
                  wallet app first: this cannot be undone.
                </p>
                {p.flags.length > 0 && <p className="mt-2 text-warning">⚠ {p.flags.join(' · ')}</p>}
              </>
            ),
          }
        : {
            title: 'Reject this payment?',
            confirm: 'Reject payment',
            danger: true,
            body: (
              <p>
                {p.email} is told why by email and on their payment form, and can submit again. TrxID{' '}
                <span className="font-mono">{p.transactionId}</span>.
              </p>
            ),
            reason: { label: 'Reason (the student sees this)', options: REJECT_REASONS },
          }
    );
    if (reason === null) return;
    setBusy(true);
    try {
      await apiJson(`/study/admin/payments/${p.id}/${approve ? 'approve' : 'reject'}`, { method: 'POST', body: JSON.stringify({ reason }) });
      toast.success(approve ? `Approved: ${p.totalMonths} month(s) added for ${p.email}` : `Rejected: ${p.email} has been told why`);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pt-3">
      {dialog}
      {ws.isOwner && <WalletNumber />}
      <div className="my-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Chips<Status>
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          items={[
            ['pending', `Pending${data ? ` (${data.pending})` : ''}`],
            ['approved', 'Approved'],
            ['rejected', 'Rejected'],
            ['all', 'All'],
          ]}
        />
        <input
          className="field sm:w-72"
          aria-label="Search payments"
          placeholder="Search TrxID, sender number or email…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </div>
      <div className="overflow-x-auto">
        <table className="admin-table">
          <thead>
            <tr>
              {['Email', 'Package', 'Wallet', 'Sender', 'TrxID', 'Submitted', 'Status / actions'].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data?.payments.map((p) => (
              <tr key={p.id}>
                <td>
                  {p.email}
                  {p.flags.map((f) => (
                    <span key={f} className="block text-xs text-warning">
                      ⚠ {f}
                    </span>
                  ))}
                </td>
                <td>
                  {p.amount}৳ · {p.baseMonths}M
                  {p.bonusMonths > 0 && <span className="block text-xs text-success">+{p.bonusMonths}M test bonus</span>}
                </td>
                <td className="capitalize">{p.wallet}</td>
                <td className="font-mono">{p.senderNumber}</td>
                <td className="font-mono">{p.transactionId}</td>
                <td>{time(p.createdAt)}</td>
                <td>
                  {p.status === 'pending' ? (
                    <div className="flex gap-1">
                      <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => act(p, true)}>
                        ✓ Approve
                      </button>
                      <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => act(p, false)}>
                        ✕ Reject
                      </button>
                    </div>
                  ) : (
                    <div>
                      <span className={`capitalize ${p.status === 'approved' ? 'text-success' : 'text-destructive'}`}>{p.status}</span>
                      {p.rejectionReason && <span className="block text-xs text-muted-foreground">“{p.rejectionReason}”</span>}
                      {p.reviewedBy && (
                        <span className="block text-xs text-muted-foreground">
                          by {p.reviewedBy} · {time(p.reviewedAt)}
                        </span>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data && <p className="p-5 text-sm text-muted-foreground">Loading payments…</p>}
        {data && data.payments.length === 0 && (
          <p className="py-10 text-sm text-muted-foreground">{q ? 'No payments match your search.' : `No ${status === 'all' ? '' : status} payments.`}</p>
        )}
      </div>
      <Pager p={data} onPage={setPage} />
    </div>
  );
}

/** The number students send money to. A typo would send real money astray, so it is checked and confirmed. */
function WalletNumber() {
  const ws = useWs();
  const [number, setNumber] = useState(ws.walletNumber);
  const [dialog, ask] = useConfirm();
  const valid = /^01[3-9]\d{8}$/.test(number);

  const save = async () => {
    if (!valid) {
      toast.error('Enter an 11-digit mobile number starting with 01.');
      return;
    }
    const ok = await ask({
      title: 'Change the wallet number?',
      confirm: 'Yes, students send here',
      body: (
        <p>
          From now on every student sends their payment to <b className="font-mono">{number}</b>. Check that it accepts Send Money on all
          the wallets you offer.
        </p>
      ),
    });
    if (ok === null) return;
    try {
      await apiJson('/study/admin/settings', { method: 'PUT', body: JSON.stringify({ walletNumber: number }) });
      toast.success('Wallet number updated');
      await ws.reload();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 py-3">
      {dialog}
      <label className="text-sm font-semibold" htmlFor="wallet-number">
        Wallet number students send to
      </label>
      <input
        id="wallet-number"
        className="field w-44 font-mono"
        inputMode="numeric"
        maxLength={11}
        value={number}
        aria-invalid={!valid}
        onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))}
      />
      <button type="button" className="btn btn-primary btn-sm" disabled={number === ws.walletNumber} onClick={save}>
        Save
      </button>
      {!valid && number && <span className="text-xs text-destructive">11 digits, starting with 01</span>}
    </div>
  );
}
