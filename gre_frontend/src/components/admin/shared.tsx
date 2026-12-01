'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal } from '@/components/kit/Modal';

/** The local calendar day (YYYY-MM-DD); slicing the ISO string would give the UTC day. */
export const date = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-CA') : '—');
export const time = (s: string | null) =>
  s ? new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export type Paged = { page: number; pageCount: number; total: number };

export function Pager({ p, onPage }: { p: Paged | null; onPage: (n: number) => void }) {
  if (!p || p.pageCount <= 1) return p ? <p className="mt-3 text-xs text-muted-foreground">{p.total} in total</p> : null;
  return (
    <div className="mt-4 flex items-center justify-between gap-2">
      <button type="button" className="btn btn-ghost" disabled={p.page <= 1} onClick={() => onPage(p.page - 1)}>
        Previous
      </button>
      <span className="text-xs text-muted-foreground">
        Page {p.page} of {p.pageCount} · {p.total} in total
      </span>
      <button type="button" className="btn btn-ghost" disabled={p.page >= p.pageCount} onClick={() => onPage(p.page + 1)}>
        Next
      </button>
    </div>
  );
}

/** A value that settles 300ms after the last keystroke, for server-side search. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function Chips<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string][] }) {
  return (
    <div className="flex flex-wrap gap-2" role="group">
      {items.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={value === v} className={`btn btn-outline btn-sm ${value === v ? 'is-on' : ''}`} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

type Ask = {
  title: string;
  body?: ReactNode;
  confirm: string;
  danger?: boolean;
  /** Ask for a reason: preset choices plus free text. */
  reason?: { label: string; options: string[] };
};

/**
 * In-app confirmation (instead of the browser's confirm/prompt):
 * `const [dialog, ask] = useConfirm(); if (await ask({...}) === null) return;`
 * Resolves to the reason text (or '' without one), or null when cancelled.
 */
export function useConfirm(): [ReactNode, (a: Ask) => Promise<string | null>] {
  const [req, setReq] = useState<Ask | null>(null);
  const [choice, setChoice] = useState('');
  const [other, setOther] = useState('');
  const resolver = useRef<((v: string | null) => void) | null>(null);

  const ask = useCallback((a: Ask) => {
    setChoice(a.reason?.options[0] ?? '');
    setOther('');
    setReq(a);
    return new Promise<string | null>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const done = (v: string | null) => {
    resolver.current?.(v);
    resolver.current = null;
    setReq(null);
  };

  const reasonText = choice === 'Other' ? other.trim() : choice;
  const dialog = (
    <Modal open={!!req} onClose={() => done(null)} title={req?.title ?? ''}>
      {req?.body && <div className="text-sm leading-relaxed">{req.body}</div>}
      {req?.reason && (
        <div className="flex flex-col gap-2">
          <label className="text-sm font-semibold" htmlFor="confirm-reason">
            {req.reason.label}
          </label>
          <select id="confirm-reason" className="select" value={choice} onChange={(e) => setChoice(e.target.value)}>
            {[...req.reason.options, 'Other'].map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
          {choice === 'Other' && (
            <input className="field" aria-label="Reason" placeholder="Write the reason" value={other} onChange={(e) => setOther(e.target.value)} />
          )}
        </div>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={() => done(null)}>
          Cancel
        </button>
        <button
          type="button"
          className={`btn ${req?.danger ? 'btn-danger' : 'btn-primary'}`}
          disabled={!!req?.reason && !reasonText}
          onClick={() => done(req?.reason ? reasonText : '')}
        >
          {req?.confirm}
        </button>
      </div>
    </Modal>
  );
  return [dialog, ask];
}
