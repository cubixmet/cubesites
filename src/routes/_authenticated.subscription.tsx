import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { CreditCard, Loader2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, PageHeader, Panel, PanelTitle, StatCard } from "@/components/app/common";
import { useDb, useCurrentUser } from "@/hooks/use-data";
import { billingQueries, billingService, pricingOf } from "@/services/account";
import { daysLeftText, priceText, rechargeError } from "@/lib/billing";
import { can } from "@/services/core";
import { formatDate, formatDateTime, formatINR } from "@/lib/format";
import { toPaise } from "@/lib/money";
import { pageHead } from "@/lib/seo";
import type { BillingPayment, Invoice } from "@/types";

export const Route = createFileRoute("/_authenticated/subscription")({
  head: pageHead(
    "Subscription",
    "Plan, usage-based billing, storage average, invoices and payment history.",
  ),
  component: Subscription,
});

const STATUS: Record<string, string> = {
  paid: "Paid",
  due: "Due",
  pending_approval: "Pending approval",
  approved: "Approved",
  rejected: "Rejected",
};

function Subscription() {
  const db = useDb();
  const user = useCurrentUser();
  const [payFor, setPayFor] = useState<Invoice | null>(null);
  const [onlineOpen, setOnlineOpen] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [rechargeOpen, setRechargeOpen] = useState(false);
  if (!can(user, "manageStaffSites")) return <EmptyState title="Only the owner can view billing" />;
  const c = billingQueries.current(db);
  const p = pricingOf(db);
  const text = priceText(p, c.taxRatePct);
  const gate = billingQueries.walletGate(db);
  const forecast = billingQueries.walletForecast(db);
  const maxB = Math.max(1, ...c.snapshots.map((s) => s.bytes));

  return (
    <>
      <PageHeader
        title="Subscription"
        subtitle={
          <>
            Usage-based plan · period {formatDate(c.period.start)} – {formatDate(c.period.end)}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard
          label={gate.walletBilling ? "Left in wallet" : "Wallet balance"}
          value={formatINR(
            gate.walletBilling ? forecast.remainingPaise : (db.wallet?.balancePaise ?? 0),
          )}
          hint={
            !gate.walletBilling
              ? "Prepaid wallet balance"
              : [
                  gate.blocked
                    ? `Short by ${formatINR(gate.shortfallPaise)}`
                    : forecast.daysLeft !== null
                      ? `Lasts ${daysLeftText(forecast.daysLeft)}`
                      : "No daily charges now",
                  gate.owedPaise > 0
                    ? `${formatINR(gate.balancePaise)} balance − ${formatINR(gate.owedPaise)} used`
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · ")
          }
        />
        <StatCard
          label="Active sites"
          value={String(c.activeSites)}
          hint={`${p.freeSites} free · ${formatINR(p.sitePerMonth)} each after`}
        />
        <StatCard
          label={p.ownerCountsAsUser ? "Users (owner included)" : "Enabled staff"}
          value={String(c.users)}
          hint={
            p.ownerCountsAsUser
              ? `${p.freeStaff} free (the owner) · ${formatINR(p.staffPerMonth)} each after`
              : `Owner excluded · ${p.freeStaff} free · ${formatINR(p.staffPerMonth)} each after`
          }
        />
        <StatCard
          label="Avg storage"
          value={`${c.avgMB.toFixed(1)} MB`}
          hint={`${p.freeStorageMB} MB free · ${c.storage.blocks} GB × ${formatINR(p.storageBlockPrice)}`}
        />
        <StatCard
          label="Estimated total"
          value={formatINR(c.total)}
          hint={`${formatINR(c.subtotal)} + ${c.taxLabel} ${c.taxRatePct}% ${formatINR(c.tax)}`}
        />
      </div>

      <Panel className="mt-5">
        <PanelTitle
          action={
            p.walletBilling ? (
              <Button size="sm" onClick={() => setRechargeOpen(true)}>
                <Wallet /> Recharge wallet
              </Button>
            ) : undefined
          }
        >
          Your plan
        </PanelTitle>
        <p className="text-sm font-semibold">{text.freeTier}</p>
        <ul className="mt-2 grid gap-1 text-sm text-muted-foreground sm:grid-cols-3">
          <li>{text.extraSite}</li>
          <li>{text.extraUser}</li>
          <li>{text.extraGb}</li>
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">
          {text.gst}. Every feature is included. Sites and users are charged by active days (monthly
          price ÷ {p.daysPerMonth} × days active) and debited from your wallet each month.
          {p.walletBilling && p.minRechargePaise > 0
            ? ` Minimum recharge ${formatINR(p.minRechargePaise)}.`
            : ""}
        </p>
      </Panel>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Panel>
          <PanelTitle
            action={
              p.walletBilling ? undefined : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={issuing}
                  onClick={async () => {
                    setIssuing(true);
                    await billingService.issueCurrentInvoice();
                    setIssuing(false);
                    toast.success("Invoice for current period is ready");
                  }}
                >
                  {issuing && <Loader2 className="animate-spin" />}Issue invoice
                </Button>
              )
            }
          >
            {p.walletBilling ? "This cycle so far — itemised" : "Current period — itemised"}
          </PanelTitle>
          <table className="w-full text-sm">
            <tbody className="divide-y">
              {c.lines.map((l) => (
                <tr key={l.label}>
                  <td className="py-2.5">
                    <p className="font-medium">{l.label}</p>
                    <p className="text-xs text-muted-foreground">{l.detail}</p>
                  </td>
                  <td className="py-2.5 text-right tabular">{formatINR(l.amountPaise)}</td>
                </tr>
              ))}
              <tr>
                <td className="py-2">Subtotal (prices exclude GST)</td>
                <td className="py-2 text-right tabular">{formatINR(c.subtotal)}</td>
              </tr>
              {(p.walletBilling || db.settings.showTaxBreakup) && (
                <tr>
                  <td className="py-2">
                    {c.taxLabel} ({c.taxRatePct}%)
                  </td>
                  <td className="py-2 text-right tabular">{formatINR(c.tax)}</td>
                </tr>
              )}
              <tr className="font-semibold">
                <td className="py-2.5">Total</td>
                <td className="py-2.5 text-right tabular">{formatINR(c.total)}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted-foreground">
            Sites and users are billed for the days they are active — a site marked inactive or
            completed is billed up to that day. Reactivation is prorated at{" "}
            {formatINR(p.sitePerMonth)} ÷ {p.daysPerMonth} × remaining days (
            {c.period.remainingDays} left).
          </p>
        </Panel>
        <Panel>
          <PanelTitle>Daily storage this period</PanelTitle>
          {c.snapshots.length === 0 ? (
            <p className="text-sm text-muted-foreground">No snapshots yet.</p>
          ) : (
            <>
              <div
                className="flex h-32 items-end gap-0.5"
                role="img"
                aria-label="Daily storage bar chart"
              >
                {c.snapshots.map((s) => (
                  <div
                    key={s.date}
                    title={`${formatDate(s.date)}: ${(s.bytes / 1048576).toFixed(1)} MB`}
                    className={`flex-1 rounded-t ${s.bytes / 1048576 > p.freeStorageMB ? "bg-warning" : "bg-primary"}`}
                    style={{ height: `${(s.bytes / maxB) * 100}%` }}
                  />
                ))}
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <dt className="text-muted-foreground">Days recorded</dt>
                <dd className="text-right">{c.snapshots.length}</dd>
                <dt className="text-muted-foreground">Arithmetic average</dt>
                <dd className="text-right">{c.avgMB.toFixed(2)} MB</dd>
                <dt className="text-muted-foreground">Above free {p.freeStorageMB} MB</dt>
                <dd className="text-right">{c.storage.overMB.toFixed(2)} MB</dd>
                <dt className="text-muted-foreground">
                  Billable {p.storageBlockMB === 1024 ? "GB (each started GB)" : "blocks"}
                </dt>
                <dd className="text-right">{c.storage.blocks}</dd>
                <dt className="font-semibold">Storage charge</dt>
                <dd className="text-right font-semibold">{formatINR(c.storage.amount)}</dd>
              </dl>
            </>
          )}
        </Panel>
      </div>

      <Panel className="mt-5">
        <PanelTitle>Invoices</PanelTitle>
        <ul className="divide-y">
          {db.invoices.map((inv) => (
            <li key={inv.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{inv.number}</p>
                <p className="text-xs text-muted-foreground">
                  {formatDate(inv.periodStart)} – {formatDate(inv.periodEnd)}
                </p>
              </div>
              <span className="text-right text-xs text-muted-foreground tabular">
                {formatINR(inv.subtotalPaise)} + {inv.taxLabel ?? c.taxLabel}{" "}
                {formatINR(inv.taxPaise)}
              </span>
              <span className="text-sm font-semibold tabular">{formatINR(inv.totalPaise)}</span>
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold">
                {STATUS[inv.status]}
              </span>
              {inv.status === "due" && (
                <>
                  <Button
                    size="sm"
                    // Wallet plans: a recharge settles due invoices automatically.
                    onClick={() => (p.walletBilling ? setRechargeOpen(true) : setOnlineOpen(true))}
                  >
                    <CreditCard /> Pay online
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setPayFor(inv)}>
                    Submit manual payment
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      </Panel>

      <Panel className="mt-5">
        <PanelTitle>Wallet activity</PanelTitle>
        {(db.wallet?.transactions?.length ?? 0) === 0 ? (
          <p className="text-sm text-muted-foreground">
            No wallet activity yet. Use “Recharge wallet” above to top up.
          </p>
        ) : (
          <ul className="divide-y text-sm">
            {db.wallet.transactions.map((t) => (
              <li key={t.id} className="flex flex-wrap justify-between gap-2 py-2.5">
                <span>
                  {formatDateTime(t.at)} · {t.kind} · {t.funding}
                  {t.note ? ` · ${t.note}` : t.reference ? ` · ${t.reference}` : ""}
                  {t.kind === "debit" && (t.basePaise ?? 0) > 0 && (
                    <span className="block text-xs text-muted-foreground">
                      {formatINR(t.basePaise ?? 0)} + {t.taxLabel ?? c.taxLabel}{" "}
                      {formatINR(t.taxPaise ?? 0)} = {formatINR(-t.amountPaise)}
                    </span>
                  )}
                </span>
                <span
                  className={`font-semibold tabular ${t.amountPaise < 0 ? "text-destructive" : ""}`}
                >
                  {formatINR(t.amountPaise)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel className="mt-5">
        <PanelTitle>Payment history</PanelTitle>
        {db.billingPayments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No payments yet.</p>
        ) : (
          <ul className="divide-y text-sm">
            {db.billingPayments.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2.5">
                <span>
                  {formatDateTime(p.at)} · {p.method.replace("_", " ")} · {p.reference}
                </span>
                <span className="font-semibold tabular">
                  {formatINR(p.amountPaise)} · {STATUS[p.status]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Dialog open={onlineOpen} onOpenChange={setOnlineOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Online payment</DialogTitle>
            <DialogDescription>
              Payment gateway integration requires the backend and is not available in this demo. No
              payment has been taken.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setOnlineOpen(false)}>OK</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ManualPaymentDialog invoice={payFor} onClose={() => setPayFor(null)} />
      <RechargeDialog open={rechargeOpen} onOpenChange={setRechargeOpen} />
    </>
  );
}

export function RechargeDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const db = useDb();
  const p = pricingOf(db);
  const [amt, setAmt] = useState("");
  const [err, setErr] = useState("");
  const [checked, setChecked] = useState(false);
  const [paying, setPaying] = useState(false);
  const check = async () => {
    const paise = toPaise(amt) ?? 0;
    const e = rechargeError(paise, p);
    setErr(e ?? "");
    if (e) return;
    if (!db.onlineRecharge) {
      setChecked(true);
      return;
    }
    setPaying(true);
    // Close first: an open dialog would block taps inside Razorpay's window.
    onOpenChange(false);
    try {
      const r = await billingService.rechargeOnline(paise);
      if (r === "paid") toast.success(`${formatINR(paise)} added to your wallet`);
      else if (r === "pending")
        toast.info("Payment received. Your wallet will update once Razorpay confirms it.");
      else toast("Recharge cancelled. No money was added.");
      if (r !== "cancelled") setAmt("");
    } catch (x) {
      toast.error(x instanceof Error ? x.message : "Couldn't start the payment.");
    } finally {
      setPaying(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) {
          setAmt("");
          setErr("");
          setChecked(false);
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Recharge wallet</DialogTitle>
          <DialogDescription>
            Minimum recharge {formatINR(p.minRechargePaise)}. Charges plus GST are debited from the
            wallet each month.
            {db.onlineRecharge ? " Pay by UPI, card or net banking through Razorpay." : ""}
          </DialogDescription>
        </DialogHeader>
        <div>
          <Label htmlFor="rc-amt">Amount (₹)</Label>
          <Input
            id="rc-amt"
            inputMode="decimal"
            className="mt-1.5 h-11"
            placeholder={(p.minRechargePaise / 100).toFixed(0)}
            value={amt}
            onChange={(e) => {
              setAmt(e.target.value);
              setErr("");
              setChecked(false);
            }}
          />
          {err && (
            <p className="mt-2 text-sm font-medium text-destructive" role="alert">
              {err}
            </p>
          )}
          {checked && (
            <p className="mt-2 rounded-lg bg-surface p-3 text-sm">
              Online payments are not live yet. Pay {formatINR(toPaise(amt) ?? 0)} by UPI or bank
              transfer and send the payment reference to <b>hello@cubixmet.com</b> or call{" "}
              <b>8921592742</b> — we credit your wallet right after.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button onClick={check} disabled={paying}>
            {paying && <Loader2 className="animate-spin" />}
            {db.onlineRecharge ? "Pay online" : "Continue"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ManualPaymentDialog({
  invoice,
  onClose,
}: {
  invoice: Invoice | null;
  onClose: () => void;
}) {
  const [method, setMethod] = useState<BillingPayment["method"]>("upi");
  const [ref, setRef] = useState("");
  const [amt, setAmt] = useState("");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  return (
    <Dialog
      open={!!invoice}
      onOpenChange={(o) => {
        if (!o) {
          onClose();
          setErr("");
          setRef("");
          setAmt("");
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Submit manual payment</DialogTitle>
          <DialogDescription>
            {invoice?.number} · {invoice && formatINR(invoice.totalPaise)}. It will stay pending
            until approved by CuboSites.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Method</Label>
            <Select value={method} onValueChange={(v) => setMethod(v as BillingPayment["method"])}>
              <SelectTrigger className="mt-1.5 h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="upi">UPI</SelectItem>
                <SelectItem value="bank_transfer">Bank transfer</SelectItem>
                <SelectItem value="cheque">Cheque</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="ref">Transaction reference</Label>
            <Input
              id="ref"
              className="mt-1.5 h-11"
              value={ref}
              onChange={(e) => setRef(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="amt">Amount paid (₹)</Label>
            <Input
              id="amt"
              inputMode="decimal"
              className="mt-1.5 h-11"
              placeholder={invoice ? (invoice.totalPaise / 100).toFixed(2) : ""}
              value={amt}
              onChange={(e) => setAmt(e.target.value)}
            />
          </div>
          {err && <p className="text-sm text-destructive">{err}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              setErr("");
              try {
                await billingService.submitManualPayment(
                  invoice!.id,
                  method,
                  ref,
                  toPaise(amt) ?? 0,
                );
                toast.success("Submitted — pending approval");
                onClose();
                setRef("");
                setAmt("");
              } catch (e) {
                setErr((e as Error).message);
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving && <Loader2 className="animate-spin" />}Submit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
