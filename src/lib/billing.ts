// Reusable CuboSites billing rules. All amounts in paise.
// The Django backend (billing/services.py + billing/charging.py) owns the real charges; this file
// mirrors the maths so the UI can preview them, explain them, and work in demo mode.
import type { InvoiceLine } from "@/types";

/** One pricing version. The workspace's active one comes from the API (`db.pricing`). */
export interface PricingRules {
  versionId?: string;
  label?: string;
  sitePerMonth: number;
  freeSites: number;
  staffPerMonth: number;
  /** Free users. For wallet versions the owner is one of them (free = owner alone). */
  freeStaff: number;
  ownerCountsAsUser: boolean;
  freeStorageMB: number;
  storageBlockMB: number;
  storageBlockPrice: number;
  daysPerMonth: number;
  /** Wallet-metered: active-day charges debited monthly, read-only when the wallet is short. */
  walletBilling: boolean;
  minRechargePaise: number;
}

/** Current pricing: free forever 2 sites · 1 user · 100 MB, then pay as you grow. */
export const PRICING_V2: PricingRules = {
  label: "Free forever + pay as you grow (2026)",
  sitePerMonth: 14900,
  freeSites: 2,
  staffPerMonth: 2900,
  freeStaff: 1,
  ownerCountsAsUser: true,
  freeStorageMB: 100,
  storageBlockMB: 1024,
  storageBlockPrice: 1900,
  daysPerMonth: 30,
  walletBilling: true,
  minRechargePaise: 19900,
};

/** Launch pricing — kept so workspaces that have not been switched still read correctly. */
export const PRICING_V1: PricingRules = {
  label: "Launch pricing (legacy)",
  sitePerMonth: 10900,
  freeSites: 3,
  staffPerMonth: 2900,
  freeStaff: 1,
  ownerCountsAsUser: false,
  freeStorageMB: 250,
  storageBlockMB: 250,
  storageBlockPrice: 500,
  daysPerMonth: 30,
  walletBilling: false,
  minRechargePaise: 0,
};

/** Default for demo mode and for screens rendered before the API answers. */
export const PRICING = PRICING_V2;

export const MIN_RECHARGE_PAISE = PRICING_V2.minRechargePaise;

const inr = (paise: number) => {
  const r = paise / 100;
  return `₹${Number.isInteger(r) ? r.toLocaleString("en-IN") : r.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const mbLabel = (mb: number) => (mb >= 1024 && mb % 1024 === 0 ? `${mb / 1024} GB` : `${mb} MB`);

/** The user-facing wording. `taxRatePct` comes from the workspace's tax rule, never a constant. */
export const priceText = (p: PricingRules, taxRatePct: number) => ({
  freeTier: `Free forever: ${p.freeSites} sites · ${p.freeStaff} user${p.freeStaff === 1 ? "" : "s"} · ${mbLabel(p.freeStorageMB)}`,
  extraSite: `${inr(p.sitePerMonth)} per extra site / month`,
  extraUser: `${inr(p.staffPerMonth)} per extra user / month`,
  extraGb: `${inr(p.storageBlockPrice)} per extra ${p.storageBlockMB === 1024 ? "GB" : mbLabel(p.storageBlockMB)} / month`,
  gst: `Prices + ${taxRatePct}% GST`,
});

// ---------------------------------------------------------------- allowances

export const siteCharge = (activeSites: number, p: PricingRules = PRICING) => {
  const billable = Math.max(0, activeSites - p.freeSites);
  return { billable, amount: billable * p.sitePerMonth };
};

/** Users competing for the free allowance: the owner counts for wallet versions. */
export const usersInScope = (enabledNonOwner: number, p: PricingRules = PRICING) =>
  enabledNonOwner + (p.ownerCountsAsUser ? 1 : 0);

/** Pass `usersInScope(...)`. (Legacy: enabled staff without the owner.) */
export const staffCharge = (users: number, p: PricingRules = PRICING) => {
  const billable = Math.max(0, users - p.freeStaff);
  return { billable, amount: billable * p.staffPerMonth };
};

export const averageMB = (bytesPerDay: number[]) =>
  bytesPerDay.length === 0
    ? 0
    : bytesPerDay.reduce((a, b) => a + b, 0) / bytesPerDay.length / (1024 * 1024);

/** Storage beyond the free MB, billed per STARTED block (1 GB): 101 MB used = 1 paid GB. */
export const storageCharge = (avgMB: number, p: PricingRules = PRICING) => {
  const over = Math.max(0, avgMB - p.freeStorageMB);
  const blocks = over > 0 ? Math.ceil(over / p.storageBlockMB) : 0;
  return { overMB: over, blocks, amount: blocks * p.storageBlockPrice };
};

// ---------------------------------------------------------------- per-day proration

/** monthly price ÷ days-per-month × billable days, rounded half-up to a paise. */
export const perDayAmount = (monthly: number, billableDays: number, p: PricingRules = PRICING) =>
  billableDays <= 0 ? 0 : Math.round((monthly * billableDays) / p.daysPerMonth);

/** Σ over days of max(0, active that day − free). `activePerDay` = count of active entities per day. */
export const billableEntityDays = (activePerDay: number[], free: number) =>
  activePerDay.reduce((a, n) => a + Math.max(0, n - free), 0);

export interface StatusEvent {
  at: string; // ISO timestamp
  active: boolean;
}

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Days (YYYY-MM-DD) in [start, end] on which an entity was active at ANY moment of the day. */
export const activeDays = (events: StatusEvent[], start: string, end: string): Set<string> => {
  const evs = events
    .map((e) => ({ t: new Date(e.at), active: e.active }))
    .sort((a, b) => a.t.getTime() - b.t.getTime())
    .map((e) => ({ day: dayKey(e.t), active: e.active }));
  const out = new Set<string>();
  let state = false;
  let i = 0;
  while (i < evs.length && evs[i].day < start) state = evs[i++].active;
  const cur = new Date(`${start}T12:00:00`);
  const last = new Date(`${end}T12:00:00`);
  for (; cur <= last; cur.setDate(cur.getDate() + 1)) {
    const k = dayKey(cur);
    let dayActive = state;
    while (i < evs.length && evs[i].day === k) {
      state = evs[i].active;
      dayActive = dayActive || state;
      i++;
    }
    if (dayActive) out.add(k);
  }
  return out;
};

/** Per-day active counts across entities → Σ max(0, count − free). */
export const billableDaysFromHistory = (
  entities: StatusEvent[][],
  free: number,
  start: string,
  end: string,
) => {
  const counts = new Map<string, number>();
  for (const ev of entities) {
    for (const d of activeDays(ev, start, end)) counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  return billableEntityDays([...counts.values()], free);
};

/** Proration for reactivating a site: monthly ÷ 30 × remaining billable days of the cycle. */
export const reactivationCharge = (remainingDays: number, p: PricingRules = PRICING) =>
  perDayAmount(p.sitePerMonth, Math.max(0, Math.min(p.daysPerMonth, remainingDays)), p);

// ---------------------------------------------------------------- GST

/** GST on an exclusive subtotal; the rate comes from the workspace's tax rule. */
export const taxOn = (subtotal: number, ratePct: number) => Math.round((subtotal * ratePct) / 100);

/** base + GST = total, as three separate figures. */
export const withGst = (base: number, ratePct: number) => {
  const tax = taxOn(base, ratePct);
  return { base, tax, total: base + tax };
};

// ---------------------------------------------------------------- wallet rules

/** Returns an error message when the amount is below the plan's minimum recharge, else null. */
export const rechargeError = (amountPaise: number, p: PricingRules = PRICING): string | null => {
  if (!Number.isFinite(amountPaise) || amountPaise <= 0) return "Enter an amount.";
  if (p.minRechargePaise && amountPaise < p.minRechargePaise) {
    const m = inr(p.minRechargePaise);
    return `Minimum recharge is ${m}. Please enter ${m} or more.`;
  }
  return null;
};

export interface WalletGate {
  walletBilling: boolean;
  blocked: boolean;
  balancePaise: number;
  owedPaise: number;
  shortfallPaise: number;
  minRechargePaise: number;
  message: string;
}

/** Block only creating new records when owed charges exceed the balance. Reads/exports stay open. */
export const walletGate = (
  balancePaise: number,
  owedPaise: number,
  p: PricingRules = PRICING,
): WalletGate => {
  const blocked = p.walletBilling && owedPaise > balancePaise;
  const shortfall = blocked ? owedPaise - balancePaise : 0;
  return {
    walletBilling: p.walletBilling,
    blocked,
    balancePaise,
    owedPaise,
    shortfallPaise: shortfall,
    minRechargePaise: p.minRechargePaise,
    message: blocked
      ? `Your wallet can't cover your charges (short by ${inr(shortfall)}). You can still view everything and export reports, but adding new records is paused. Recharge ${inr(Math.max(shortfall, p.minRechargePaise))} or more to continue.`
      : "",
  };
};

/** Warn the owner when the wallet covers this many days or fewer. */
export const LOW_WALLET_DAYS = 7;

export interface WalletForecast {
  /** Balance minus everything used but not yet debited. Never below zero. */
  remainingPaise: number;
  /** Today's usage cost per day, GST included. */
  dailyPaise: number;
  /** Full days the remaining balance covers at today's usage; null when nothing is chargeable. */
  daysLeft: number | null;
  /** Still working, but close to running out. */
  low: boolean;
}

/** What is really left in the wallet and how long it lasts at today's sites, users and storage. */
export const walletForecast = (
  gate: Pick<WalletGate, "walletBilling" | "blocked" | "balancePaise" | "owedPaise">,
  usage: { activeSites: number; users: number; avgMB: number; taxRatePct: number },
  p: PricingRules = PRICING,
): WalletForecast => {
  const remainingPaise = Math.max(0, gate.balancePaise - gate.owedPaise);
  const monthly =
    siteCharge(usage.activeSites, p).amount +
    staffCharge(usage.users, p).amount +
    storageCharge(usage.avgMB, p).amount;
  // Kept unrounded: rounding a small daily cost would skew the number of days.
  const dailyPaise = (monthly * (100 + usage.taxRatePct)) / (100 * p.daysPerMonth);
  const daysLeft =
    gate.walletBilling && dailyPaise > 0 ? Math.floor(remainingPaise / dailyPaise) : null;
  return {
    remainingPaise,
    dailyPaise,
    daysLeft,
    low: !gate.blocked && daysLeft !== null && daysLeft <= LOW_WALLET_DAYS,
  };
};

/** "about 40 days" · "about 1 day" · "less than a day" */
export const daysLeftText = (days: number) =>
  days < 1 ? "less than a day" : `about ${days} day${days === 1 ? "" : "s"}`;

// ---------------------------------------------------------------- billing period (legacy-compatible)

/** Current 30-day billing period starting on the 1st of the month. */
export const billingPeriod = (now = new Date(), p: PricingRules = PRICING) => {
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(start);
  end.setDate(start.getDate() + p.daysPerMonth - 1);
  const dayIndex = Math.floor((now.getTime() - start.getTime()) / 86400000);
  const remaining = Math.max(0, p.daysPerMonth - dayIndex);
  const iso = (d: Date) =>
    new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return { start: iso(start), end: iso(end), remainingDays: remaining };
};

// ---------------------------------------------------------------- invoice lines

/** Count-based preview lines (demo mode / legacy). Live data uses the server's active-day lines. */
export const buildInvoiceLines = (
  opts: { activeSites: number; enabledStaff: number; avgMB: number },
  p: PricingRules = PRICING,
): InvoiceLine[] => {
  const s = siteCharge(opts.activeSites, p);
  const users = usersInScope(opts.enabledStaff, p);
  const st = staffCharge(users, p);
  const g = storageCharge(opts.avgMB, p);
  return [
    {
      label: "Extra sites",
      detail: `${opts.activeSites} active · ${p.freeSites} free · ${s.billable} × ${inr(p.sitePerMonth)}`,
      amountPaise: s.amount,
    },
    {
      label: "Extra users",
      detail: `${users} user${users === 1 ? "" : "s"}${p.ownerCountsAsUser ? " (owner included)" : ""} · ${p.freeStaff} free · ${st.billable} × ${inr(p.staffPerMonth)}`,
      amountPaise: st.amount,
    },
    {
      label: "Extra storage",
      detail: `${opts.avgMB.toFixed(1)} MB avg · ${mbLabel(p.freeStorageMB)} free · ${g.blocks} × ${inr(p.storageBlockPrice)}`,
      amountPaise: g.amount,
    },
  ];
};
