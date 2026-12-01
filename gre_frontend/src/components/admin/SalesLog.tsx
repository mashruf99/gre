'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiJson } from '@/lib/api';
import { Pager, time, useDebounced, type Paged } from './shared';

type Row = { key: string; amount: number; count: number };
type Sales = {
  revenue: number;
  payments: number;
  thisMonth: number;
  byWallet: Row[];
  byPackage: Row[];
  byMonth: Row[];
  plans: { months: number; bdt: number; label: string }[];
};

const WALLET: Record<string, string> = { bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket', upay: 'Upay' };

/** Revenue from approved payments, computed on the server. */
export function SalesTab() {
  const [s, setS] = useState<Sales | null>(null);
  useEffect(() => {
    apiJson<Sales>('/study/admin/sales').then(setS, (err) => toast.error((err as Error).message));
  }, []);
  if (!s) return <p className="p-5 text-sm text-muted-foreground">Loading sales…</p>;

  const tiles: [string, string][] = [
    ['Total revenue', `${s.revenue}৳`],
    ['This month', `${s.thisMonth}৳`],
    ['Approved payments', String(s.payments)],
  ];
  const bar = (r: Row, label: string) => (
    <div key={r.key} className="flex items-center gap-3 py-2 text-sm">
      <b className="w-24">{label}</b>
      <div className="h-2 flex-1 overflow-hidden rounded bg-elevated">
        <div className="h-full bg-primary" style={{ width: `${s.revenue ? (r.amount / s.revenue) * 100 : 0}%` }} />
      </div>
      <span className="w-44 text-right">
        {r.amount}৳ · {r.count} payment{r.count === 1 ? '' : 's'}
      </span>
    </div>
  );

  return (
    <div className="py-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {tiles.map(([l, v]) => (
          <div className="metric-item" key={l}>
            <p className="metric-label">{l}</p>
            <div className="metric-number">{v}</div>
          </div>
        ))}
      </div>
      <h2 className="mb-2 mt-7 font-display text-lg font-bold">By wallet</h2>
      {s.byWallet.length ? s.byWallet.map((r) => bar(r, WALLET[r.key] ?? r.key)) : <p className="text-sm text-muted-foreground">No sales yet.</p>}
      <h2 className="mb-2 mt-7 font-display text-lg font-bold">By package</h2>
      {s.byPackage.length ? (
        s.byPackage.map((r) => bar(r, s.plans.find((p) => String(p.months) === r.key)?.label ?? `${r.key} months`))
      ) : (
        <p className="text-sm text-muted-foreground">No sales yet.</p>
      )}
      <h2 className="mb-2 mt-7 font-display text-lg font-bold">By month</h2>
      {s.byMonth.length ? s.byMonth.map((r) => bar(r, r.key)) : <p className="text-sm text-muted-foreground">No sales yet.</p>}
    </div>
  );
}

type Entry = { id: number; actor: string; action: string; target: string | null; details: Record<string, unknown> | null; at: string };

const ACTION: Record<string, string> = {
  'payment.approve': 'Approved payment',
  'payment.reject': 'Rejected payment',
  'user.delete': 'Deleted account',
  'user.block': 'Blocked account',
  'user.unblock': 'Unblocked account',
  'user.extend': 'Added a month',
  'user.revoke': 'Ended pass',
  'user.sign-out': 'Signed out everywhere',
  'words.import': 'Imported words',
  'words.delete': 'Deleted word',
  'settings.wallet-number': 'Changed wallet number',
};

function detail(d: Record<string, unknown> | null): string {
  if (!d) return '';
  return Object.entries(d)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' · ');
}

/** Who did what, from the website and the Strapi panel. */
export function LogTab() {
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<(Paged & { entries: Entry[] }) | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await apiJson<Paged & { entries: Entry[] }>(`/study/admin/log?page=${page}&q=${encodeURIComponent(q)}`));
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [page, q]);
  useEffect(() => {
    // Data fetch; state is only set after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  return (
    <div className="pt-3">
      <input
        className="field mb-3 sm:w-72"
        aria-label="Search the log"
        placeholder="Search by staff, action or target…"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setPage(1);
        }}
      />
      <div className="overflow-x-auto">
        <table className="admin-table">
          <thead>
            <tr>
              {['When', 'Who', 'What', 'Target', 'Details'].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data?.entries.map((e) => (
              <tr key={e.id}>
                <td>{time(e.at)}</td>
                <td>{e.actor}</td>
                <td>{ACTION[e.action] ?? e.action}</td>
                <td className="font-mono">{e.target ?? '—'}</td>
                <td className="max-w-md whitespace-normal text-xs text-muted-foreground">{detail(e.details)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data && <p className="p-5 text-sm text-muted-foreground">Loading…</p>}
        {data && data.entries.length === 0 && <p className="p-5 text-sm text-muted-foreground">Nothing recorded yet.</p>}
      </div>
      <Pager p={data} onPage={setPage} />
    </div>
  );
}
