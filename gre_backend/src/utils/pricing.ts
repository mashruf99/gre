/**
 * Pass packages, in one place for every payment controller.
 *
 * The frontend reads these from GET /api/study/state rather than keeping its
 * own copy, so changing a price here is the whole change.
 */
export const PLANS = [
  { months: 1, bdt: 49, label: '1 Month' },
  { months: 2, bdt: 79, label: '2 Months' },
  { months: 3, bdt: 99, label: '3 Months', best: true },
] as const;

export const WALLETS = ['bkash', 'nagad', 'rocket', 'upay'] as const;

/** Shown until an admin saves a wallet number in the admin panel. */
export const DEFAULT_WALLET_NUMBER = process.env.WALLET_NUMBER ?? '01XXXXXXXXX';

export function planFor(months: number) {
  return PLANS.find((p) => p.months === months) ?? null;
}
