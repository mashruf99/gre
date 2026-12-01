'use client';

import JSON5 from 'json5';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiJson } from '@/lib/api';
import { parseDelimited } from '@/lib/csv';
import { useWs } from '@/components/study/Workspace';
import { Pager, useConfirm, useDebounced, type Paged } from './shared';

type Word = {
  masterId: number;
  word: string;
  pos: string | null;
  meaningBn: string | null;
  meaningEn: string | null;
  syn: string | null;
  ant: string | null;
  sentence: string | null;
  isFreeTrial: boolean;
};
type Report = { created: number; updated: number; errors: string[]; replaced?: string[] };

const EMPTY = { masterId: '', word: '', pos: '', meaningBn: '', meaningEn: '', syn: '', ant: '', sentence: '' };
type Form = typeof EMPTY;
const FIELD_LABEL: Record<keyof Form, string> = {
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

/**
 * A word list from JSON (an array, or a `const wordsData = [...]` file) or
 * from CSV / TSV with a header row. Rows without a card number are numbered
 * by their place in the file, so a long list never renumbers itself.
 */
function parseList(text: string): Record<string, unknown>[] {
  const t = text.trim();
  let rows: Record<string, unknown>[];
  if (t.startsWith('[') || t.startsWith('{') || /=\s*\[/.test(t.slice(0, 200))) {
    const match = t.match(/\[[\s\S]*\]/);
    const parsed = JSON5.parse(match?.[0] ?? t);
    if (!Array.isArray(parsed)) throw new Error('not an array');
    rows = parsed;
  } else {
    rows = parseDelimited(t);
    if (!rows.length || !rows.some((r) => 'word' in r)) throw new Error('no "word" column');
  }
  return rows.map((r, i) => {
    const id = r.masterId ?? r.master_id ?? r.id;
    return { ...r, masterId: id === undefined || id === '' ? i + 1 : Number(id) };
  });
}

export function Words() {
  const ws = useWs();
  const [dialog, ask] = useConfirm();
  const [form, setForm] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [listKey, setListKey] = useState(0);

  const saveOne = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.word.trim() || !Number(form.masterId)) {
      toast.error('A card number and a word are required.');
      return;
    }
    setSaving(true);
    try {
      const r = await apiJson<Report>('/study/admin/words', {
        method: 'POST',
        body: JSON.stringify({ words: [{ ...form, masterId: Number(form.masterId) }] }),
      });
      if (r.errors.length) {
        toast.error(r.errors[0]);
        return; // keep the form so the mistake can be fixed
      }
      toast.success(r.created ? `Card #${form.masterId} added` : `Card #${form.masterId} updated`);
      setForm(EMPTY);
      setListKey((k) => k + 1);
      await ws.reload();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (w: Word) => {
    const ok = await ask({
      title: `Delete card #${w.masterId} ${w.word}?`,
      confirm: 'Delete word',
      danger: true,
      body: <p>It disappears from every deck and quiz. Students keep their history for it. Re-import the card to bring it back.</p>,
    });
    if (ok === null) return;
    try {
      await apiJson(`/study/admin/words/${w.masterId}`, { method: 'DELETE' });
      toast.success(`Deleted ${w.word}`);
      setListKey((k) => k + 1);
      await ws.reload();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const edit = (w: Word) => {
    setForm({
      masterId: String(w.masterId),
      word: w.word,
      pos: w.pos ?? '',
      meaningBn: w.meaningBn ?? '',
      meaningEn: w.meaningEn ?? '',
      syn: w.syn ?? '',
      ant: w.ant ?? '',
      sentence: w.sentence ?? '',
    });
    document.getElementById('word-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-8 py-4">
      {dialog}
      <WordTable key={listKey} onEdit={edit} onDelete={remove} />

      <form id="word-form" onSubmit={saveOne} className="space-y-3 border-t pt-6">
        <h2 className="font-display text-lg font-bold">{form.masterId && form.word ? `Edit card #${form.masterId}` : 'Add a word'}</h2>
        <p className="text-sm text-muted-foreground">Saving a card number that already exists updates that card.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {(Object.keys(EMPTY) as (keyof Form)[]).map((k) => (
            <label key={k} className="flex flex-col gap-1 text-sm">
              {FIELD_LABEL[k]}
              <input
                className="field"
                lang={k === 'meaningBn' ? 'bn' : undefined}
                inputMode={k === 'masterId' ? 'numeric' : undefined}
                value={form[k]}
                onChange={(e) => setForm({ ...form, [k]: k === 'masterId' ? e.target.value.replace(/\D/g, '') : e.target.value })}
              />
            </label>
          ))}
        </div>
        <div className="flex gap-2">
          <button className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save word'}
          </button>
          {form !== EMPTY && (
            <button type="button" className="btn btn-ghost" onClick={() => setForm(EMPTY)}>
              Clear
            </button>
          )}
        </div>
      </form>

      <BulkImport onDone={() => setListKey((k) => k + 1)} />
    </div>
  );
}

function WordTable({ onEdit, onDelete }: { onEdit: (w: Word) => void; onDelete: (w: Word) => void }) {
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<(Paged & { words: Word[] }) | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await apiJson<Paged & { words: Word[] }>(`/study/admin/words?page=${page}&q=${encodeURIComponent(q)}`));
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
    <section className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="font-display text-lg font-bold">Word list {data && <span className="text-sm font-normal text-muted-foreground">({data.total})</span>}</h2>
        <input
          className="field sm:w-72"
          aria-label="Search words"
          placeholder="Search word, meaning or card #…"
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
              {['#', 'Word', 'Bangla', 'English', 'Free', ''].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data?.words.map((w) => (
              <tr key={w.masterId}>
                <td className="font-mono">{w.masterId}</td>
                <td className="font-semibold">{w.word}</td>
                <td lang="bn" className="max-w-48 truncate font-bangla">
                  {w.meaningBn ?? '—'}
                </td>
                <td className="max-w-72 truncate">{w.meaningEn ?? '—'}</td>
                <td>{w.isFreeTrial ? '✓' : ''}</td>
                <td>
                  <div className="flex gap-1">
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => onEdit(w)}>
                      Edit
                    </button>
                    <button type="button" className="btn btn-outline btn-sm text-destructive" onClick={() => onDelete(w)}>
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data && <p className="p-5 text-sm text-muted-foreground">Loading words…</p>}
        {data && data.words.length === 0 && <p className="p-5 text-sm text-muted-foreground">{q ? 'No words match.' : 'No words yet. Import a list below.'}</p>}
      </div>
      <Pager p={data} onPage={setPage} />
    </section>
  );
}

function BulkImport({ onDone }: { onDone: () => void }) {
  const ws = useWs();
  const [dialog, ask] = useConfirm();
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [check, setCheck] = useState<Report | null>(null);
  const [markFree, setMarkFree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [result, setResult] = useState<Report | null>(null);

  const send = async (list: Record<string, unknown>[], dryRun: boolean) => {
    const total: Report = { created: 0, updated: 0, errors: [], replaced: [] };
    for (let i = 0; i < list.length; i += BATCH) {
      const r = await apiJson<Report>('/study/admin/words', {
        method: 'POST',
        body: JSON.stringify({ words: list.slice(i, i + BATCH), markFree, offset: i, dryRun }),
      });
      total.created += r.created;
      total.updated += r.updated;
      total.errors.push(...r.errors);
      total.replaced!.push(...(r.replaced ?? []));
      setProgress(`${dryRun ? 'Checked' : 'Imported'} ${Math.min(i + BATCH, list.length)} of ${list.length}`);
    }
    return total;
  };

  /** Step 1: read the list and ask the server what an import would do, without saving. */
  const preview = async () => {
    let parsed: Record<string, unknown>[];
    try {
      parsed = parseList(text);
      if (!parsed.length) throw new Error('empty');
    } catch {
      toast.error('Could not read this list. Use a JSON array of word objects, or CSV/TSV with a header row including "word".');
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      setRows(parsed);
      setCheck(await send(parsed, true));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** Step 2: import for real. */
  const run = async () => {
    if (!rows) return;
    const ok = await ask({
      title: `Import ${rows.length} words?`,
      confirm: 'Import',
      body: (
        <p>
          {check?.created ?? 0} new, {check?.updated ?? 0} updated, {check?.errors.length ?? 0} skipped.
          {!!check?.replaced?.length && ` ${check.replaced.length} cards will get a different word.`}
          {markFree && ` Cards #1–${ws.rules.trialSize} in this list become the free cards; free flags elsewhere stay as they are.`}
        </p>
      ),
    });
    if (ok === null) return;
    setBusy(true);
    try {
      const r = await send(rows, false);
      setResult(r);
      setRows(null);
      setCheck(null);
      toast.success(`${r.created} added, ${r.updated} updated${r.errors.length ? `, ${r.errors.length} skipped` : ''}`);
      onDone();
      await ws.reload();
    } catch (err) {
      toast.error(`Import stopped: ${(err as Error).message}. Batches already sent are saved; run it again to finish.`);
    } finally {
      setBusy(false);
    }
  };

  const errors = result?.errors ?? check?.errors ?? [];
  const download = () => {
    const url = URL.createObjectURL(new Blob([errors.join('\n')], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'import-problems.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-3 border-t pt-6">
      {dialog}
      <h2 className="font-display text-lg font-bold">Import a word list</h2>
      <p className="text-sm leading-relaxed text-muted-foreground">
        JSON (an array of objects) or CSV / TSV pasted from a spreadsheet, with a header row. Columns: <code>word</code> (required),{' '}
        <code>masterId</code>, <code>pos</code>, <code>meaningBn</code>, <code>meaningEn</code>, <code>syn</code>, <code>ant</code>,{' '}
        <code>sentence</code>. Without <code>masterId</code>, cards are numbered by their row. An existing card number is updated.
      </p>
      <label className="btn btn-outline btn-sm cursor-pointer">
        Choose a file (.json, .csv, .tsv)
        <input
          type="file"
          accept=".json,.js,.txt,.csv,.tsv,application/json,text/csv"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) {
              setText(await f.text());
              setRows(null);
              setCheck(null);
            }
            e.target.value = '';
          }}
        />
      </label>
      <textarea
        className="field font-mono text-xs"
        rows={8}
        aria-label="Word list"
        placeholder={'[{ "word": "ABATE", "meaningBn": "হ্রাস পাওয়া", "meaningEn": "to become less intense" }]\n\nor\n\nword,meaningBn,meaningEn\nABATE,হ্রাস পাওয়া,to become less intense'}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setRows(null);
          setCheck(null);
        }}
      />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={markFree} onChange={(e) => setMarkFree(e.target.checked)} />
        <span>
          Make cards #1–{ws.rules.trialSize} in this list the free cards (free study and the free test). Leave this off when you are only
          updating words.
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-outline" disabled={busy || !text.trim()} onClick={preview}>
          {busy && !rows ? 'Checking…' : '1. Check the list'}
        </button>
        <button type="button" className="btn btn-primary" disabled={busy || !rows || !check} onClick={run}>
          {busy && rows ? 'Importing…' : `2. Import${rows ? ` ${rows.length} words` : ''}`}
        </button>
        <span className="text-sm text-muted-foreground">{progress}</span>
      </div>

      {rows && check && (
        <div className="rounded-lg border p-4 text-sm">
          <p>
            <b>{rows.length}</b> rows: <span className="text-success">{check.created} new</span> ·{' '}
            <span>{check.updated} update existing cards</span> ·{' '}
            <span className={check.errors.length ? 'text-destructive' : ''}>{check.errors.length} would be skipped</span>
          </p>
          {!!check.replaced?.length && (
            <div className="alert alert-warn mt-3">
              <b>⚠ {check.replaced.length} existing cards would get a different word.</b> Rows without a card number are numbered 1, 2, 3…, so
              they replace those cards. Add a <code>masterId</code> column if that is not what you want.
              <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5 font-mono text-xs">
                {check.replaced.slice(0, 100).map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-3 overflow-x-auto">
            <table className="admin-table">
              <thead>
                <tr>
                  {['#', 'Word', 'Bangla', 'English'].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 5).map((r, i) => (
                  <tr key={i}>
                    <td className="font-mono">{String(r.masterId)}</td>
                    <td>{String(r.word ?? '')}</td>
                    <td lang="bn" className="font-bangla">
                      {String(r.meaningBn ?? r.meaning_bn ?? r.bangla ?? '—')}
                    </td>
                    <td className="max-w-72 truncate">{String(r.meaningEn ?? r.meaning_en ?? r.meaning ?? r.definition ?? '—')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 5 && <p className="mt-2 text-xs text-muted-foreground">…and {rows.length - 5} more</p>}
          </div>
        </div>
      )}

      {errors.length > 0 && (
        <div className="alert alert-error">
          <div className="flex items-center justify-between gap-2">
            <b>
              {errors.length} {result ? 'skipped' : 'would be skipped'}
            </b>
            <button type="button" className="btn btn-ghost btn-sm" onClick={download}>
              Download the list
            </button>
          </div>
          <ul className="mt-1 max-h-48 list-disc overflow-y-auto pl-5">
            {errors.slice(0, 200).map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
          {errors.length > 200 && <p className="mt-1">…and {errors.length - 200} more in the download.</p>}
        </div>
      )}
    </section>
  );
}
