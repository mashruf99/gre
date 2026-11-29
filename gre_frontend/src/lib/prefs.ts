/** Per-device display preferences, kept on <html> and in localStorage. */
export const ACCENTS = ['crimson', 'gold', 'emerald', 'cobalt', 'silver'] as const;
export type Accent = (typeof ACCENTS)[number];

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode: the change still applies for this visit.
  }
}

export function isDark() {
  return document.documentElement.classList.contains('dark');
}

export function setDark(dark: boolean) {
  document.documentElement.classList.toggle('dark', dark);
  store('theme', dark ? 'dark' : 'light');
}

export function getAccent(): Accent {
  return (document.documentElement.dataset.accent as Accent) || 'crimson';
}

export function setAccent(accent: Accent) {
  if (accent === 'crimson') delete document.documentElement.dataset.accent;
  else document.documentElement.dataset.accent = accent;
  store('accent', accent);
}

export function getScale() {
  return Number(getComputedStyle(document.documentElement).getPropertyValue('--font-scale')) || 1;
}

export function setScale(n: number) {
  const v = Math.max(0.84, Math.min(1.36, Math.round(n * 100) / 100));
  document.documentElement.style.setProperty('--font-scale', String(v));
  store('fontScale', String(v));
  return v;
}
