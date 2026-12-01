'use client';

import JSON5 from 'json5';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiJson } from '@/lib/api';
import { useWs } from './Workspace';

type AdminUser = {
  id: number;
  email: string;
  username: string;
  createdAt: string;
  role: string | null;
  roleType: string | null;
  accessExpiresAt: string | null;
  provider: string;
  mastered: number;
  seen: number;
  studySeconds: number;
  trialQuizScore: number | null;
  earnedBonusMonth: boolean;
};

type AdminPayment = {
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
};

/** The Admin role sees payments and users; the Owner sees every tab. */
const TABS = [
  ['payments', 'Payments', false],
  ['users', 'Users', false],
  ['words', 'Word manager', true],
  ['sales', 'Analytics & sales', true],
] as const;
type Tab = (typeof TABS)[number][0];

const isStaff = (u: AdminUser) => u.roleType === 'admin' || u.roleType === 'owner';

/** The local calendar day (YYYY-MM-DD); slicing the ISO string would give the UTC day. */
const date = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-CA') : '—');
const monthOf = (s: string) => date(s).slice(0, 7);
const time = (s: string | null) => (s ? new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const active = (u: AdminUser) => isStaff(u) || (!!u.accessExpiresAt && new Date(u.accessExpiresAt) > new Date());

function useAdminData() {
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [payments, setPayments] = useState<AdminPayment[] | null>(null);
  const refresh = useCallback(async () => {
    try {
      const [u, p] = await Promise.all([
        apiJson<{ users: AdminUser[] }>('/study/admin/users'),
        apiJson<{ payments: AdminPayment[] }>('/study/admin/payments'),
      ]);
      setUsers(u.users);
      setPayments(p.payments);
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, []);
  useEffect(() => {
    // Data fetch on mount; state is only set after the requests resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);
  return { users, payments, refresh };
}

export function AdminPanel() {
  const ws = useWs();
  const [tab, setTab] = useState<Tab>('payments');
  const data = useAdminData();

  if (!ws.isAdmin) return <p className="py-20 text-center text-muted-foreground">Admins only.</p>;
  const pending = data.payments?.filter((p) => p.status === 'pending').length ?? 0;

  return (
    <div>
      <div className="study-title">
        <div>
          <h1>
            Admin Table <span className="text-primary">⚙</span>
          </h1>
          <p>{ws.isOwner ? 'Owner: users, payments, words and sales.' : 'Admin: approve payments, payment history and student accounts.'}</p>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => void Promise.all([data.refresh(), ws.reload()])}>
          Refresh
        </button>
      </div>
      <div className="tabs no-scrollbar" role="tablist">
        {TABS.filter(([, , ownerOnly]) => ws.isOwner || !ownerOnly).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
            {label}
            {id === 'payments' && pending > 0 && <span className="ml-1 rounded bg-primary px-1.5 text-[10px] text-primary-foreground">{pending}</span>}
          </button>
        ))}
      </div>
      {tab === 'users' && <Users users={data.users} refresh={data.refresh} />}
      {tab === 'payments' && <Payments payments={data.payments} refresh={data.refresh} />}
      {tab === 'words' && ws.isOwner && <Words />}
      {tab === 'sales' && ws.isOwner && <Sales users={data.users ?? []} payments={data.payments ?? []} />}
    </div>
  );
}

function Users({ users, refresh }: { users: AdminUser[] | null; refresh: () => Promise<void> }) {
  const ws = useWs();
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  const remove = async (u: AdminUser) => {
    if (!confirm(`Delete ${u.email}? Their study record is erased and they are signed out. Their payments stay in the history. This cannot be undone.`)) return;
    setBusy(true);
    try {
      await apiJson(`/study/admin/users/${u.id}`, { method: 'DELETE' });
      toast.success(`Deleted ${u.email}`);
      await refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  // Owners cannot be deleted here; Admins only by the Owner; nobody deletes themselves.
  const canDelete = (u: AdminUser) =>
    u.id !== ws.user.id && u.roleType !== 'owner' && (ws.isOwner || !isStaff(u));

  const act = async (u: AdminUser, kind: 'extend' | 'revoke' | 'sign-out') => {
    if (kind === 'revoke' && !confirm(`End ${u.email}'s pass now?`)) return;
    setBusy(true);
    try {
      await apiJson(`/study/admin/users/${u.id}/${kind}`, { method: 'POST', body: JSON.stringify({ months: 1 }) });
      toast.success(kind === 'extend' ? 'Added one month' : kind === 'revoke' ? 'Pass ended' : 'Signed out on every device');
      await refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const list = (users ?? []).filter((u) => `${u.email} ${u.username}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <div className="pt-3">
      <input className="field" aria-label="Search users" placeholder="Search by email or name…" value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="mt-4 overflow-x-auto">
        <table className="admin-table">
          <thead>
            <tr>
              {['Email', 'Pass', 'Assessment', 'Mastered', 'Seen', 'Study time', 'Joined', 'Actions'].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((u) => (
              <tr key={u.id}>
                <td>
                  {u.email}
                  {isStaff(u) && <span className="ml-2 font-mono text-[10px] text-primary">{u.roleType?.toUpperCase()}</span>}
                  <span className="block text-[11px] text-muted-foreground">{u.provider === 'google' ? 'Google' : 'Password'}</span>
                </td>
                <td>
                  <span className={active(u) ? 'text-success' : 'text-muted-foreground'}>{active(u) ? 'Active' : u.accessExpiresAt ? 'Expired' : 'Free'}</span>
                  <span className="block text-[11px] text-muted-foreground">{isStaff(u) ? 'unlimited' : date(u.accessExpiresAt)}</span>
                </td>
                <td>
                  {u.trialQuizScore === null ? '—' : `${u.trialQuizScore}/${ws.rules.trialSize}`}
                  {u.earnedBonusMonth && <span className="block text-[11px] text-success">+1M bonus</span>}
                </td>
                <td>{u.mastered}</td>
                <td>{u.seen}</td>
                <td>{Math.floor(u.studySeconds / 60)} min</td>
                <td>{date(u.createdAt)}</td>
                <td>
                  <div className="flex gap-1">
                    {ws.isOwner && (
                      <>
                        <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => act(u, 'extend')}>
                          +1 month
                        </button>
                        {!isStaff(u) && active(u) && (
                          <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => act(u, 'revoke')}>
                            End pass
                          </button>
                        )}
                        <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => act(u, 'sign-out')} title="Ends every session — the account signs in again on up to 2 devices">
                          Sign out all
                        </button>
                      </>
                    )}
                    {canDelete(u) && (
                      <button type="button" className="btn btn-outline btn-sm text-destructive" disabled={busy} onClick={() => remove(u)}>
                        Delete
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!users && <p className="p-5 text-xs text-muted-foreground">Loading accounts…</p>}
        {users && list.length === 0 && <p className="p-5 text-xs text-muted-foreground">No accounts match.</p>}
      </div>
    </div>
  );
}

function Payments({ payments, refresh }: { payments: AdminPayment[] | null; refresh: () => Promise<void> }) {
  const ws = useWs();
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [number, setNumber] = useState(ws.walletNumber);
  const [busy, setBusy] = useState(false);

  const act = async (p: AdminPayment, approve: boolean) => {
    let reason = '';
    if (!approve) {
      const r = prompt('Reason for rejecting (kept in the payment history):', 'Transaction not found');
      if (r === null) return;
      reason = r;
    }
    setBusy(true);
    try {
      await apiJson(`/study/admin/payments/${p.id}/${approve ? 'approve' : 'reject'}`, { method: 'POST', body: JSON.stringify({ reason }) });
      toast.success(approve ? `Approved — ${p.totalMonths} month(s) added` : 'Rejected');
      await refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saveNumber = async () => {
    try {
      await apiJson('/study/admin/settings', { method: 'PUT', body: JSON.stringify({ walletNumber: number }) });
      toast.success('Wallet number updated');
      await ws.reload();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const list = (payments ?? []).filter((p) => filter === 'all' || p.status === filter);
  return (
    <div className="pt-3">
      {ws.isOwner && (
        <div className="flex flex-wrap items-center gap-2 py-3">
          <span className="text-xs font-semibold">Wallet number students send to</span>
          <input className="field w-44" aria-label="Wallet number" inputMode="numeric" maxLength={11} value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))} />
          <button type="button" className="btn btn-primary btn-sm" onClick={saveNumber}>
            Save
          </button>
        </div>
      )}
      <div className="my-3 flex gap-2">
        {(['pending', 'approved', 'rejected', 'all'] as const).map((s) => (
          <button key={s} type="button" aria-pressed={filter === s} className={`btn btn-outline btn-sm capitalize ${filter === s ? 'is-on' : ''}`} onClick={() => setFilter(s)}>
            {s}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="admin-table">
          <thead>
            <tr>
              {['Email', 'Package', 'Bonus', 'Total', 'Wallet', 'Sender', 'TrxID', 'Submitted', 'Status / actions'].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id}>
                <td>{p.email}</td>
                <td>
                  {p.amount}৳ · {p.baseMonths}M
                </td>
                <td>{p.bonusMonths ? `+${p.bonusMonths}M` : '—'}</td>
                <td>{p.totalMonths} months</td>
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
                      {p.rejectionReason && <span className="block text-[11px] text-muted-foreground">“{p.rejectionReason}”</span>}
                      {p.reviewedBy && (
                        <span className="block text-[11px] text-muted-foreground">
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
        {!payments && <p className="p-5 text-xs text-muted-foreground">Loading payments…</p>}
        {payments && list.length === 0 && <p className="py-10 text-sm text-muted-foreground">No {filter === 'all' ? '' : filter} payments.</p>}
      </div>
    </div>
  );
}

const EMPTY = { masterId: '', word: '', pos: '', meaningBn: '', meaningEn: '', syn: '', ant: '', sentence: '' };
const FIELD_LABEL: Record<keyof typeof EMPTY, string> = {
  masterId: 'Card #',
  word: 'Word',
  pos: 'Part of speech',
  meaningBn: 'Bangla meaning',
  meaningEn: 'English meaning',
  syn: 'Synonyms (comma-separated)',
  ant: 'Antonyms (comma-separated)',
  sentence: 'Example sentence',
};
const BATCH = 200;

/** Pulls the first [...] array out of pasted JSON or a `const wordsData = [...]` file. */
function parseWords(text: string): Record<string, unknown>[] {
  const match = text.match(/\[[\s\S]*\]/);
  const parsed = JSON5.parse(match?.[0] ?? text);
  if (!Array.isArray(parsed)) throw new Error('not an array');
  return parsed;
}

function Words() {
  const ws = useWs();
  const [form, setForm] = useState(EMPTY);
  const [text, setText] = useState('');
  const [markFree, setMarkFree] = useState(true);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<{ created: number; updated: number; errors: string[] } | null>(null);
  const [progress, setProgress] = useState('');

  const send = async (rows: Record<string, unknown>[], free: boolean) => {
    const total = { created: 0, updated: 0, errors: [] as string[] };
    for (let i = 0; i < rows.length; i += BATCH) {
      const r = await apiJson<typeof total>('/study/admin/words', {
        method: 'POST',
        body: JSON.stringify({ words: rows.slice(i, i + BATCH), markFree: free }),
      });
      total.created += r.created;
      total.updated += r.updated;
      total.errors.push(...r.errors);
      setProgress(`${Math.min(i + BATCH, rows.length)} / ${rows.length} processed`);
    }
    return total;
  };

  const run = async (rows: Record<string, unknown>[], free: boolean) => {
    setBusy(true);
    setReport(null);
    try {
      const r = await send(rows, free);
      setReport(r);
      toast.success(`${r.created} added, ${r.updated} updated${r.errors.length ? `, ${r.errors.length} skipped` : ''}`);
      await ws.reload();
    } catch (err) {
      toast.error(`Import stopped: ${(err as Error).message}. Batches already sent are saved; run it again to finish.`);
    } finally {
      setBusy(false);
    }
  };

  const saveOne = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.word.trim() || !Number(form.masterId)) {
      toast.error('A card number and a word are required.');
      return;
    }
    void run([{ ...form, masterId: Number(form.masterId) }], false).then(() => setForm(EMPTY));
  };

  const importBulk = () => {
    let rows: Record<string, unknown>[];
    try {
      rows = parseWords(text);
      if (!rows.length) throw new Error('empty');
    } catch {
      toast.error('Paste a JSON array of word objects, e.g. [{ "word": "ABATE", "meaningBn": "…" }].');
      return;
    }
    void run(rows, markFree);
  };

  return (
    <div className="space-y-6 py-4">
      <p className="text-xs text-muted-foreground">
        {ws.totalWords} words in the list. Imports update a card when its number already exists.
      </p>

      <form onSubmit={saveOne} className="space-y-3">
        <h2 className="font-display text-lg font-bold">Single word · add or edit</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {(Object.keys(EMPTY) as (keyof typeof EMPTY)[]).map((k) => (
            <input
              key={k}
              className="field"
              aria-label={FIELD_LABEL[k]}
              placeholder={FIELD_LABEL[k]}
              inputMode={k === 'masterId' ? 'numeric' : undefined}
              value={form[k]}
              onChange={(e) => setForm({ ...form, [k]: e.target.value })}
            />
          ))}
        </div>
        <button className="btn btn-primary" disabled={busy}>
          Save word
        </button>
      </form>

      <div className="space-y-3 border-t pt-5">
        <h2 className="font-display text-lg font-bold">Bulk import (JSON)</h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          An array of objects with <code>word</code> plus any of <code>masterId</code>, <code>pos</code>, <code>meaningBn</code>,{' '}
          <code>meaningEn</code>, <code>syn</code>, <code>ant</code>, <code>sentence</code>. Without <code>masterId</code>, cards are numbered in the
          order given. Synonyms and antonyms can be a comma-separated string or an array.
        </p>
        <label className="btn btn-outline btn-sm cursor-pointer">
          Choose a .json file
          <input
            type="file"
            accept=".json,.js,.txt,application/json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setText(await f.text());
              e.target.value = '';
            }}
          />
        </label>
        <textarea
          className="field font-mono text-xs"
          rows={10}
          aria-label="Words JSON"
          placeholder='[{ "word": "ABATE", "pos": "verb", "meaningBn": "হ্রাস পাওয়া", "meaningEn": "to become less intense", "syn": "subside, wane", "ant": "intensify", "sentence": "The storm abated by morning." }]'
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={markFree} onChange={(e) => setMarkFree(e.target.checked)} />
          Make cards #1–{ws.rules.trialSize} the free cards (study hand and assessment)
        </label>
        <div className="flex items-center gap-3">
          <button type="button" className="btn btn-primary" disabled={busy || !text.trim()} onClick={importBulk}>
            {busy ? 'Importing…' : 'Import words'}
          </button>
          <span className="text-xs text-muted-foreground">{progress}</span>
        </div>
        {report && report.errors.length > 0 && (
          <div className="alert alert-error max-h-48 overflow-y-auto">
            <b>{report.errors.length} skipped:</b>
            <ul className="mt-1 list-disc pl-5">
              {report.errors.slice(0, 100).map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

function Sales({ users, payments }: { users: AdminUser[]; payments: AdminPayment[] }) {
  const ws = useWs();
  const approved = payments.filter((p) => p.status === 'approved');
  const month = date(new Date().toISOString()).slice(0, 7);
  const sum = (list: AdminPayment[]) => list.reduce((n, p) => n + p.amount, 0);
  const revenue = sum(approved);
  const months = Array.from(new Set(approved.map((p) => monthOf(p.createdAt)))).sort().reverse();
  const tiles: [string, string | number][] = [
    ['Total revenue', `${revenue} BDT`],
    ['This month', `${sum(approved.filter((p) => monthOf(p.createdAt) === month))} BDT`],
    ['Active paid users', users.filter((u) => u.role !== 'Admin' && active(u)).length],
    ['Total users', users.length],
    ['Assessment bonus earned', users.filter((u) => u.earnedBonusMonth).length],
  ];

  return (
    <div className="py-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        {tiles.map(([l, v]) => (
          <div className="metric-item" key={l}>
            <p className="metric-label">{l.toUpperCase()}</p>
            <div className="metric-number">{v}</div>
          </div>
        ))}
      </div>

      <h2 className="mb-4 mt-7 font-display text-lg font-bold">By wallet</h2>
      {ws.wallets.map((w) => {
        const rows = approved.filter((p) => p.wallet === w);
        const amount = sum(rows);
        return (
          <div key={w} className="flex items-center gap-3 py-2 text-xs">
            <b className="w-16 capitalize">{w}</b>
            <div className="h-2 flex-1 overflow-hidden rounded bg-elevated">
              <div className="h-full bg-primary" style={{ width: `${revenue ? (amount / revenue) * 100 : 0}%` }} />
            </div>
            <span className="w-40 text-right">
              {amount} BDT · {rows.length} payments
            </span>
          </div>
        );
      })}

      <h2 className="mb-4 mt-7 font-display text-lg font-bold">By package</h2>
      {ws.plans.map((p) => {
        const rows = approved.filter((a) => a.baseMonths === p.months);
        return (
          <div key={p.months} className="flex justify-between border-b py-3 text-xs">
            <span>
              {p.bdt}৳ · {p.label}
            </span>
            <span>
              {rows.length} sales · {sum(rows)} BDT
            </span>
          </div>
        );
      })}

      <h2 className="mb-4 mt-7 font-display text-lg font-bold">Monthly sales</h2>
      {months.length === 0 ? (
        <p className="text-xs text-muted-foreground">No approved sales yet.</p>
      ) : (
        months.map((m) => (
          <div key={m} className="flex justify-between border-b py-3 text-xs">
            <span>{m}</span>
            <span>{sum(approved.filter((p) => monthOf(p.createdAt) === m))} BDT</span>
          </div>
        ))
      )}
    </div>
  );
}
