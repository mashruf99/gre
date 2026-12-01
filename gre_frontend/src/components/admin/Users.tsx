'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiJson } from '@/lib/api';
import { useWs } from '@/components/study/Workspace';
import { Chips, Pager, date, useConfirm, useDebounced, type Paged } from './shared';

type User = {
  id: number;
  email: string;
  username: string;
  createdAt: string;
  role: string | null;
  roleType: string | null;
  accessExpiresAt: string | null;
  blocked: boolean;
  provider: string;
  mastered: number;
  seen: number;
  studySeconds: number;
  trialQuizScore: number | null;
  earnedBonusMonth: boolean;
};
type Filter = 'all' | 'paid' | 'free' | 'staff' | 'blocked';
type Data = Paged & { users: User[]; stats: { total: number; paid: number; bonus: number } };

const isStaff = (u: User) => u.roleType === 'admin' || u.roleType === 'owner';
const active = (u: User) => isStaff(u) || (!!u.accessExpiresAt && new Date(u.accessExpiresAt) > new Date());

export function Users() {
  const ws = useWs();
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, ask] = useConfirm();

  const load = useCallback(async () => {
    try {
      setData(await apiJson<Data>(`/study/admin/users?filter=${filter}&page=${page}&q=${encodeURIComponent(q)}`));
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [filter, page, q]);

  useEffect(() => {
    // Data fetch; state is only set after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Owners cannot be touched here; Admins only by the Owner; nobody acts on themselves.
  const canManage = (u: User) => u.id !== ws.user.id && u.roleType !== 'owner' && (ws.isOwner || !isStaff(u));

  const run = async (u: User, kind: 'extend' | 'revoke' | 'sign-out' | 'block' | 'unblock' | 'delete') => {
    const asks = {
      extend: { title: `Add one month for ${u.email}?`, confirm: 'Add one month', body: <p>Their pass is extended by one calendar month. Use this for refunds or goodwill, not for payments (approve those instead).</p> },
      revoke: { title: `End ${u.email}'s pass now?`, confirm: 'End pass', danger: true, body: <p>They go back to the free cards straight away. Their progress is kept.</p> },
      'sign-out': { title: `Sign ${u.email} out everywhere?`, confirm: 'Sign out', body: <p>Every session ends. They can sign in again on up to two devices.</p> },
      block: { title: `Block ${u.email}?`, confirm: 'Block account', danger: true, body: <p>They are signed out now and cannot sign in until unblocked. Nothing is deleted.</p> },
      unblock: { title: `Unblock ${u.email}?`, confirm: 'Unblock', body: <p>They can sign in again.</p> },
      delete: {
        title: `Delete ${u.email}?`,
        confirm: 'Delete account',
        danger: true,
        body: <p>Their study record is erased and they are signed out. Their payments stay in the history. This cannot be undone; blocking is the reversible option.</p>,
      },
    } as const;
    if ((await ask(asks[kind])) === null) return;
    setBusy(true);
    try {
      if (kind === 'delete') await apiJson(`/study/admin/users/${u.id}`, { method: 'DELETE' });
      else if (kind === 'block' || kind === 'unblock')
        await apiJson(`/study/admin/users/${u.id}/block`, { method: 'POST', body: JSON.stringify({ blocked: kind === 'block' }) });
      else await apiJson(`/study/admin/users/${u.id}/${kind}`, { method: 'POST', body: JSON.stringify({ months: 1 }) });
      toast.success(
        { extend: 'One month added', revoke: 'Pass ended', 'sign-out': 'Signed out everywhere', block: 'Account blocked', unblock: 'Account unblocked', delete: 'Account deleted' }[kind]
      );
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
      {data && (
        <p className="mb-3 text-sm text-muted-foreground">
          {data.stats.total} accounts · {data.stats.paid} with an active pass · {data.stats.bonus} holding a test bonus
        </p>
      )}
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Chips<Filter>
          value={filter}
          onChange={(v) => {
            setFilter(v);
            setPage(1);
          }}
          items={[
            ['all', 'All'],
            ['paid', 'Active pass'],
            ['free', 'Free'],
            ['staff', 'Staff'],
            ['blocked', 'Blocked'],
          ]}
        />
        <input
          className="field sm:w-72"
          aria-label="Search users"
          placeholder="Search email or username…"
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
              {['Email', 'Pass', 'Free test', 'Mastered', 'Seen', 'Study time', 'Joined', 'Actions'].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data?.users.map((u) => (
              <tr key={u.id} className={u.blocked ? 'opacity-60' : undefined}>
                <td>
                  {u.email}
                  {isStaff(u) && <span className="ml-2 font-mono text-xs text-accent-bright">{u.roleType?.toUpperCase()}</span>}
                  {u.blocked && <span className="ml-2 font-mono text-xs text-destructive">BLOCKED</span>}
                  <span className="block text-xs text-muted-foreground">{u.provider === 'google' ? 'Google' : 'Password'}</span>
                </td>
                <td>
                  <span className={active(u) ? 'text-success' : 'text-muted-foreground'}>{active(u) ? 'Active' : u.accessExpiresAt ? 'Expired' : 'Free'}</span>
                  <span className="block text-xs text-muted-foreground">{isStaff(u) ? 'unlimited' : date(u.accessExpiresAt)}</span>
                </td>
                <td>
                  {u.trialQuizScore === null ? '—' : `${u.trialQuizScore}/${ws.rules.trialSize}`}
                  {u.earnedBonusMonth && <span className="block text-xs text-success">+1M bonus</span>}
                </td>
                <td>{u.mastered}</td>
                <td>{u.seen}</td>
                <td>{Math.floor(u.studySeconds / 60)} min</td>
                <td>{date(u.createdAt)}</td>
                <td>
                  <div className="flex gap-1">
                    {ws.isOwner && (
                      <>
                        <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => run(u, 'extend')}>
                          +1 month
                        </button>
                        {!isStaff(u) && active(u) && (
                          <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => run(u, 'revoke')}>
                            End pass
                          </button>
                        )}
                        <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => run(u, 'sign-out')}>
                          Sign out all
                        </button>
                      </>
                    )}
                    {canManage(u) && (
                      <>
                        <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => run(u, u.blocked ? 'unblock' : 'block')}>
                          {u.blocked ? 'Unblock' : 'Block'}
                        </button>
                        <button type="button" className="btn btn-outline btn-sm text-destructive" disabled={busy} onClick={() => run(u, 'delete')}>
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data && <p className="p-5 text-sm text-muted-foreground">Loading accounts…</p>}
        {data && data.users.length === 0 && <p className="p-5 text-sm text-muted-foreground">No accounts match.</p>}
      </div>
      <Pager p={data} onPage={setPage} />
    </div>
  );
}
