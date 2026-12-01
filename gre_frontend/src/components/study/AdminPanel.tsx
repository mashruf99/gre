'use client';

import { useCallback, useRef, useState } from 'react';
import { Payments } from '@/components/admin/Payments';
import { LogTab, SalesTab } from '@/components/admin/SalesLog';
import { Users } from '@/components/admin/Users';
import { Words } from '@/components/admin/Words';
import { useWs } from './Workspace';

/** The Admin role sees payments and users; the Owner sees every tab. */
const TABS = [
  { id: 'payments', label: 'Payments', ownerOnly: false },
  { id: 'users', label: 'Users', ownerOnly: false },
  { id: 'words', label: 'Words', ownerOnly: true },
  { id: 'sales', label: 'Sales', ownerOnly: true },
  { id: 'log', label: 'Activity log', ownerOnly: true },
] as const;
type Tab = (typeof TABS)[number]['id'];

export function AdminPanel() {
  const ws = useWs();
  const [tab, setTab] = useState<Tab>('payments');
  const [pending, setPending] = useState<number | null>(null);
  // Remounting a tab reloads its data.
  const [version, setVersion] = useState(0);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onPending = useCallback((n: number) => setPending(n), []);

  if (!ws.isAdmin) return <p className="py-20 text-center text-muted-foreground">Admins only.</p>;
  const tabs = TABS.filter((t) => ws.isOwner || !t.ownerOnly);

  // Arrow keys move between tabs, as screen-reader users expect.
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = tabs[(i + d + tabs.length) % tabs.length]!;
    setTab(next.id);
    tabRefs.current[next.id]?.focus();
  };

  return (
    <div>
      <div className="study-title">
        <div>
          <h1>
            Admin <span className="text-accent-bright">⚙</span>
          </h1>
          <p>{ws.isOwner ? 'Owner: payments, users, words, sales and the activity log.' : 'Admin: approve payments, payment history and student accounts.'}</p>
        </div>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => {
            setVersion((v) => v + 1);
            void ws.reload();
          }}
        >
          Refresh
        </button>
      </div>
      <div className="tabs no-scrollbar" role="tablist" aria-label="Admin sections">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[t.id] = el;
            }}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className={`tab ${tab === t.id ? 'active' : ''}`}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {t.label}
            {t.id === 'payments' && !!pending && (
              <span className="ml-1 rounded bg-primary px-1.5 text-xs text-primary-foreground" aria-label={`${pending} pending`}>
                {pending}
              </span>
            )}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} key={`${tab}-${version}`}>
        {tab === 'payments' && <Payments onPending={onPending} />}
        {tab === 'users' && <Users />}
        {tab === 'words' && ws.isOwner && <Words />}
        {tab === 'sales' && ws.isOwner && <SalesTab />}
        {tab === 'log' && ws.isOwner && <LogTab />}
      </div>
    </div>
  );
}
