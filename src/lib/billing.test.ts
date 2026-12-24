import { describe, expect, it } from "vitest";
import {
  PRICING_V1,
  PRICING_V2,
  activeDays,
  billableDaysFromHistory,
  billableEntityDays,
  buildInvoiceLines,
  perDayAmount,
  priceText,
  reactivationCharge,
  rechargeError,
  siteCharge,
  staffCharge,
  storageCharge,
  taxOn,
  usersInScope,
  daysLeftText,
  walletForecast,
  walletGate,
  withGst,
} from "./billing";
import { totalFrom, unitFrom, toPaise } from "./money";

const P = PRICING_V2;

describe("free tier: 2 sites · 1 user (owner counts) · 100 MB", () => {
  it("first 2 active sites are free, then ₹149 each", () => {
    expect(siteCharge(2).amount).toBe(0);
    expect(siteCharge(3).amount).toBe(14900);
    expect(siteCharge(5).amount).toBe(3 * 14900);
  });
  it("the owner is the one free user; any staff or site manager is paid at ₹29", () => {
    expect(staffCharge(usersInScope(0, P), P).amount).toBe(0); // owner alone
    expect(staffCharge(usersInScope(1, P), P).amount).toBe(2900);
    expect(staffCharge(usersInScope(3, P), P).amount).toBe(3 * 2900);
  });
  it("legacy version keeps excluding the owner", () => {
    expect(usersInScope(1, PRICING_V1)).toBe(1);
    expect(staffCharge(1, PRICING_V1).amount).toBe(0);
    expect(siteCharge(4, PRICING_V1).amount).toBe(10900);
  });
  it("100 MB of storage is free", () => {
    expect(P.freeStorageMB * 1024 * 1024).toBe(104857600);
    expect(storageCharge(100).amount).toBe(0);
  });
});

describe("storage rounds up per started GB", () => {
  it("101 MB used = 1 paid GB = ₹19", () => {
    expect(storageCharge(101).blocks).toBe(1);
    expect(storageCharge(101).amount).toBe(1900);
  });
  it("exactly 1 GB over is 1 GB; one byte more is 2", () => {
    expect(storageCharge(100 + 1024).blocks).toBe(1);
    expect(storageCharge(100 + 1024 + 0.01).blocks).toBe(2);
    expect(storageCharge(100 + 5 * 1024).amount).toBe(5 * 1900);
  });
});

describe("per-day proration (monthly ÷ 30 × active days)", () => {
  it("a full month of an extra site is exactly ₹149", () => {
    expect(perDayAmount(14900, 30)).toBe(14900);
  });
  it("10 active days of an extra site", () => {
    expect(perDayAmount(14900, 10)).toBe(4967);
  });
  it("15 active days of an extra user", () => {
    expect(perDayAmount(2900, 15)).toBe(1450);
  });
  it("only entities beyond the free allowance are billable each day", () => {
    // 2 sites all 5 days, a 3rd site on the last 2 days
    expect(billableEntityDays([2, 2, 2, 3, 3], 2)).toBe(2);
  });
  it("counts a day if the site was active at any moment of it (completed mid-month pays to that day)", () => {
    const ev = [
      { at: "2026-03-01T09:00:00", active: true },
      { at: "2026-03-10T17:00:00", active: false },
    ];
    expect(activeDays(ev, "2026-03-01", "2026-03-30").size).toBe(10);
  });
  it("marking inactive just before the billing date cannot avoid charges", () => {
    const ev = [
      { at: "2026-01-05T09:00:00", active: true },
      { at: "2026-03-29T23:00:00", active: false },
    ];
    expect(activeDays(ev, "2026-03-01", "2026-03-30").size).toBe(29);
  });
  it("on/off in the same day is one day", () => {
    const ev = [
      { at: "2026-03-05T09:00:00", active: true },
      { at: "2026-03-05T10:00:00", active: false },
    ];
    expect(activeDays(ev, "2026-03-01", "2026-03-30").size).toBe(1);
  });
  it("history → billable days for a third site active 21–30 March", () => {
    const always = [{ at: "2026-01-01T00:00:00", active: true }];
    const late = [{ at: "2026-03-21T08:00:00", active: true }];
    expect(
      billableDaysFromHistory([always, always, late], P.freeSites, "2026-03-01", "2026-03-30"),
    ).toBe(10);
  });
});

describe("reactivation proration at the new ₹149", () => {
  it("₹149 ÷ 30 × remaining days", () => {
    expect(reactivationCharge(30)).toBe(14900);
    expect(reactivationCharge(15)).toBe(7450);
    expect(reactivationCharge(10)).toBe(4967);
    expect(reactivationCharge(0)).toBe(0);
    expect(reactivationCharge(45)).toBe(14900); // capped at a month
  });
});

describe("GST is a separate line (rate from the tax rule, not a constant)", () => {
  it("base + GST = total", () => {
    expect(withGst(14900, 18)).toEqual({ base: 14900, tax: 2682, total: 17582 });
  });
  it("uses whatever rate it is given", () => {
    expect(taxOn(14900, 12)).toBe(1788);
    expect(taxOn(25, 18)).toBe(5); // 4.5 rounds half up
  });
  it("invoice preview lines carry no GST (shown separately)", () => {
    const lines = buildInvoiceLines({ activeSites: 3, enabledStaff: 1, avgMB: 101 });
    expect(lines.map((l) => l.amountPaise)).toEqual([14900, 2900, 1900]);
  });
});

describe("minimum recharge ₹199", () => {
  it("rejects anything below with a clear message", () => {
    expect(rechargeError(19899)).toBe("Minimum recharge is ₹199. Please enter ₹199 or more.");
    expect(rechargeError(100)).toContain("₹199");
  });
  it("accepts ₹199 and above", () => {
    expect(rechargeError(19900)).toBeNull();
    expect(rechargeError(50000)).toBeNull();
  });
  it("asks for an amount when empty", () => {
    expect(rechargeError(0)).toBe("Enter an amount.");
  });
  it("legacy plans have no minimum", () => {
    expect(rechargeError(100, PRICING_V1)).toBeNull();
  });
});

describe("read-only when the wallet cannot cover charges", () => {
  it("blocks creating when owed > balance and tells the user to recharge", () => {
    const g = walletGate(0, 586);
    expect(g.blocked).toBe(true);
    expect(g.shortfallPaise).toBe(586);
    expect(g.message).toMatch(/view everything/);
    expect(g.message).toMatch(/Recharge ₹199/);
  });
  it("is not blocked when the wallet covers it", () => {
    expect(walletGate(20000, 17582).blocked).toBe(false);
  });
  it("a free workspace with an empty wallet is never blocked", () => {
    expect(walletGate(0, 0).blocked).toBe(false);
  });
  it("legacy plans are never gated", () => {
    expect(walletGate(0, 99999, PRICING_V1).blocked).toBe(false);
  });
});

describe("remaining balance and days left", () => {
  const usage = { activeSites: 4, users: 3, avgMB: 500, taxRatePct: 18 }; // ₹375 + GST a month
  it("₹1,000 lasts about 67 days for 4 sites, 3 users and 1 extra GB", () => {
    const f = walletForecast(walletGate(100000, 0), usage);
    expect(f.dailyPaise).toBeCloseTo(1475);
    expect(f.daysLeft).toBe(67);
    expect(f.low).toBe(false);
  });
  it("subtracts usage that has not been debited yet", () => {
    const f = walletForecast(walletGate(100000, 40000), usage);
    expect(f.remainingPaise).toBe(60000);
    expect(f.daysLeft).toBe(40);
  });
  it("warns at 7 days left, not at 8", () => {
    expect(walletForecast(walletGate(1475 * 7, 0), usage).low).toBe(true);
    expect(walletForecast(walletGate(1475 * 8, 0), usage).low).toBe(false);
  });
  it("leaves the paused state to the blocked banner", () => {
    const f = walletForecast(walletGate(1000, 5000), usage);
    expect(f.remainingPaise).toBe(0);
    expect(f.low).toBe(false);
  });
  it("never warns free workspaces or legacy plans", () => {
    const free = { activeSites: 2, users: 1, avgMB: 50, taxRatePct: 18 };
    expect(walletForecast(walletGate(0, 0), free)).toMatchObject({ daysLeft: null, low: false });
    expect(walletForecast(walletGate(0, 0, PRICING_V1), usage, PRICING_V1).low).toBe(false);
  });
  it("words the days clearly", () => {
    expect([0, 1, 40].map(daysLeftText)).toEqual([
      "less than a day",
      "about 1 day",
      "about 40 days",
    ]);
  });
});

describe("pricing wording", () => {
  const t = priceText(P, 18);
  it("matches the required copy", () => {
    expect(t.freeTier).toBe("Free forever: 2 sites · 1 user · 100 MB");
    expect(t.extraSite).toBe("₹149 per extra site / month");
    expect(t.extraUser).toBe("₹29 per extra user / month");
    expect(t.extraGb).toBe("₹19 per extra GB / month");
    expect(t.gst).toBe("Prices + 18% GST");
  });
  it("takes the GST rate from the tax rule it is given", () => {
    expect(priceText(P, 12).gst).toBe("Prices + 12% GST");
  });
});

describe("price calculations", () => {
  it("computes total and unit safely", () => {
    expect(totalFrom(2.5, toPaise("410.50")!)).toBe(102625);
    expect(unitFrom(3, 100000)).toBe(33333);
    expect(unitFrom(0, 100000)).toBeNull();
  });
});
