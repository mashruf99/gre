'use client';

import { dailyTarget, todayKey } from '@/lib/words';
import { useWs } from './Workspace';

export function StudyMetrics() {
  const { profile, totalWords, mastered, history, dailyLog, examDate, setTarget } = useWs();
  const count = Object.keys(mastered).length;
  const weak = Object.values(history).filter((h) => h.status === 'weak').length;
  const done = dailyLog[todayKey()] ?? 0;
  const quota = profile.customDailyTarget ?? dailyTarget(totalWords - count, examDate);
  const hands = Math.floor(Object.values(dailyLog).reduce((a, b) => a + b, 0) / 20);

  return (
    <div className="bento-row no-scrollbar">
      <section className="metric-item">
        <div className="metric-label">♠ DAILY TARGET HAND</div>
        <div className="flex items-center justify-between">
          <div className="metric-number">
            {done}
            <span> / {quota} cards</span>
          </div>
          <Ring value={quota ? done / quota : 0} />
        </div>
        <div className="flex items-center gap-2">
          <input
            aria-label="Daily target (cards)"
            type="number"
            min={1}
            max={5000}
            className="field h-7 w-20 text-xs"
            placeholder="Auto"
            value={profile.customDailyTarget ?? ''}
            step={1}
            onChange={(e) => {
              // Whole cards only: the server refuses 2.5, and a refused value
              // used to hold back every later sync.
              const n = Math.round(Number(e.target.value));
              setTarget(e.target.value && Number.isFinite(n) ? Math.max(1, Math.min(5000, n)) : null);
            }}
          />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTarget(profile.customDailyTarget === null ? 20 : null)}>
            {profile.customDailyTarget === null ? '✎ Set manually' : 'Use auto'}
          </button>
        </div>
      </section>
      <section className="metric-item">
        <div className="metric-label">♥ CLEARED & MASTERED</div>
        <div className="flex items-center justify-between">
          <div className="metric-number">
            {count}
            <span> / {totalWords}</span>
          </div>
          <Ring value={totalWords ? count / totalWords : 0} />
        </div>
        <p className="text-xs text-muted-foreground">
          {weak} in practice pile · {Math.max(0, totalWords - Object.keys(history).length)} unseen
        </p>
      </section>
      <section className="metric-item">
        <div className="metric-label">♦ TABLE ENGAGEMENT</div>
        <div className="metric-number">
          {hands}
          <span> hands played</span>
        </div>
        <div className="heatmap">
          {Array.from({ length: 14 }, (_, i) => {
            const d = new Date();
            d.setDate(d.getDate() - 13 + i);
            const key = todayKey(d);
            const n = dailyLog[key] ?? 0;
            return <div key={key} title={`${key}: ${n} cards`} data-level={n === 0 ? 0 : n < 5 ? 1 : n < 10 ? 2 : n < 20 ? 3 : 4} />;
          })}
        </div>
        <p className="mt-2 text-[10px] text-muted-foreground">Last 14 days</p>
      </section>
    </div>
  );
}

function Ring({ value }: { value: number }) {
  const pct = Math.min(100, Math.round(value * 100));
  return (
    <svg className="metric-ring" viewBox="0 0 42 42" role="img" aria-label={`${pct}%`}>
      <circle cx="21" cy="21" r="17" className="ring-track" />
      <circle cx="21" cy="21" r="17" className="ring-progress" pathLength="100" strokeDasharray={`${pct} 100`} />
      <text x="21" y="24" textAnchor="middle">
        {pct}%
      </text>
    </svg>
  );
}
