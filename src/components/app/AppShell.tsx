import type { ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  AlarmClock,
  AlertTriangle,
  Bell,
  Building2,
  CreditCard,
  FileBarChart,
  Home,
  LogOut,
  Menu,
  NotebookPen,
  Plus,
  Settings,
  Users,
  Wallet,
  ListChecks,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { PwaInstallButton } from "@/components/app/PwaInstall";
import { cn } from "@/lib/utils";
import { useDb, useCurrentUser } from "@/hooks/use-data";
import { authService } from "@/services/auth";
import { billingQueries, notificationService } from "@/services/account";
import { can } from "@/services/core";
import { daysLeftText } from "@/lib/billing";
import { formatDateTime, formatINR, ROLE_LABEL } from "@/lib/format";
import type { PermissionKey } from "@/types";

const NAV: { to: string; label: string; icon: typeof Home; perm?: PermissionKey }[] = [
  { to: "/dashboard", label: "Dashboard", icon: Home },
  { to: "/sites", label: "Sites", icon: Building2 },
  { to: "/entries", label: "Entries", icon: ListChecks },
  { to: "/notes", label: "Notes", icon: NotebookPen },
  { to: "/reminders", label: "Reminders", icon: AlarmClock },
  { to: "/payments", label: "Client payments", icon: Wallet, perm: "viewFinancials" },
  { to: "/staff", label: "Staff", icon: Users, perm: "manageStaffSites" },
  { to: "/reports", label: "Reports", icon: FileBarChart, perm: "reports" },
  { to: "/activity", label: "Activity log", icon: Activity },
  { to: "/subscription", label: "Subscription", icon: CreditCard, perm: "manageStaffSites" },
  { to: "/settings", label: "Settings", icon: Settings },
];

export const navFor = (u: ReturnType<typeof useCurrentUser>) =>
  NAV.filter((n) => !n.perm || can(u, n.perm));

export function Logo({ className, onDark }: { className?: string; onDark?: boolean }) {
  return (
    <img
      src="/logo.png"
      alt="CuboSites"
      className={cn(
        "h-8 w-auto max-w-[11rem] object-contain object-left sm:h-9 sm:max-w-[13rem]",
        onDark && "brightness-0 invert",
        className,
      )}
    />
  );
}

function UserMenu() {
  const user = useCurrentUser();
  const nav = useNavigate();
  if (!user) return null;
  const initials = user.name
    .split(" ")
    .map((s) => s[0])
    .join("")
    .slice(0, 2);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="grid size-10 place-items-center rounded-full bg-accent text-sm font-semibold text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Profile menu"
        >
          {initials}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          <p className="font-semibold">{user.name}</p>
          <p className="text-xs font-normal text-muted-foreground">
            {ROLE_LABEL[user.role]} · {user.email}
          </p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => nav({ to: "/settings" })}>
          <Settings /> Account settings
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => nav({ to: "/privacy" })}>
          Privacy & Terms
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            authService.logout();
            nav({ to: "/login" });
          }}
        >
          <LogOut /> Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Notifications() {
  const db = useDb();
  const unread = db.notifications.filter((n) => !n.read).length;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Notifications (${unread} unread)`}
          className="relative"
        >
          <Bell className="!size-5" />
          {unread > 0 && (
            <span className="absolute right-1.5 top-1.5 grid size-4 place-items-center rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground">
              {unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-semibold">Notifications</p>
          <Button
            size="sm"
            variant="ghost"
            disabled={!unread}
            onClick={() => notificationService.markAllRead()}
          >
            Mark all read
          </Button>
        </div>
        <ul className="max-h-80 overflow-y-auto">
          {db.notifications.length === 0 && (
            <li className="p-4 text-sm text-muted-foreground">You're all caught up.</li>
          )}
          {db.notifications.map((n) => (
            <li key={n.id}>
              <button
                onClick={() => notificationService.markRead(n.id)}
                className={cn(
                  "block w-full px-3 py-2.5 text-left hover:bg-muted",
                  !n.read && "bg-accent/40",
                )}
              >
                <p className="text-sm font-medium">{n.title}</p>
                <p className="text-xs text-muted-foreground">{n.body}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">{formatDateTime(n.at)}</p>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** Friendly low-balance notice. Only creating new records is paused; everything stays readable. */
function WalletBanner() {
  const db = useDb();
  const user = useCurrentUser();
  const gate = billingQueries.walletGate(db);
  if (!gate.walletBilling) return null;
  const canRecharge = can(user, "manageStaffSites");
  if (!gate.blocked) {
    // Early warning goes only to people who can recharge; other staff can't act on it.
    const f = canRecharge ? billingQueries.walletForecast(db) : null;
    if (!f?.low || f.daysLeft === null) return null;
    return (
      <div
        role="status"
        className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-warning/40 bg-warning/15 px-4 py-2.5 text-sm md:px-8"
      >
        <AlertTriangle className="size-4 shrink-0 text-warning-foreground" />
        <p className="min-w-0 flex-1">
          <b>Your wallet is running low.</b> {formatINR(f.remainingPaise)} left, enough for{" "}
          {daysLeftText(f.daysLeft)} at today’s usage. Recharge now so new entries don’t pause.
        </p>
        <Button asChild size="sm">
          <Link to="/subscription">Recharge wallet</Link>
        </Button>
      </div>
    );
  }
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-warning/40 bg-warning/15 px-4 py-2.5 text-sm md:px-8"
    >
      <AlertTriangle className="size-4 shrink-0 text-warning-foreground" />
      <p className="min-w-0 flex-1">
        <b>Your wallet needs a recharge.</b> You can still view everything and export reports —
        adding new entries, payments, photos, sites and users is paused until the balance covers
        your charges
        {gate.shortfallPaise > 0 ? ` (short by ${formatINR(gate.shortfallPaise)})` : ""}.
      </p>
      {canRecharge ? (
        <Button asChild size="sm">
          <Link to="/subscription">Recharge wallet</Link>
        </Button>
      ) : (
        <span className="text-xs text-muted-foreground">Ask the account owner to recharge.</span>
      )}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const user = useCurrentUser();
  const db = useDb();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const items = navFor(user);
  const active = (to: string) => path === to || path.startsWith(to + "/");
  const title =
    items.find((n) => active(n.to))?.label ??
    (path.startsWith("/entry") ? "New entry" : path.startsWith("/more") ? "More" : "");

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background md:flex-row">
      <aside className="hidden h-full w-64 shrink-0 flex-col border-r bg-sidebar p-4 md:flex">
        <Link to="/dashboard" className="mb-6 px-2">
          <Logo />
        </Link>
        {can(user, "createEntries") && (
          <Button asChild size="lg" className="mb-4">
            <Link to="/entry/new">
              <Plus /> Add entry
            </Link>
          </Button>
        )}
        <nav className="flex-1 space-y-0.5 overflow-y-auto">
          {items.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                active(to)
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "text-sidebar-foreground/80 hover:bg-muted",
              )}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          ))}
        </nav>
        <div className="mt-4 rounded-lg border bg-card p-3 text-xs">
          <p className="truncate font-semibold">{db.account.businessName}</p>
          <p className="text-muted-foreground">{db.account.district}</p>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden">
        <header className="z-30 flex h-16 min-w-0 shrink-0 items-center gap-2 border-b bg-background/90 px-4 backdrop-blur md:px-8">
          <Link to="/dashboard" className="min-w-0 shrink md:hidden">
            <Logo className="h-7 max-w-[9.5rem]" />
          </Link>
          <p className="hidden min-w-0 truncate text-sm font-medium text-muted-foreground md:block">
            {title}
          </p>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <PwaInstallButton className="mr-1 h-9" />
            <Notifications />
            <UserMenu />
          </div>
        </header>
        <WalletBanner />
        <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 pb-6 pt-5 md:px-8 md:pb-10">
          {children}
        </main>
        <nav
          className="pb-safe z-40 grid shrink-0 grid-cols-4 border-t bg-card md:hidden"
          aria-label="Primary"
        >
          {[
            { to: "/dashboard", label: "Home", icon: Home },
            { to: "/sites", label: "Sites", icon: Building2 },
            { to: "/entry/new", label: "Add Entry", icon: Plus, primary: true },
            { to: "/more", label: "More", icon: Menu },
          ].map(({ to, label, icon: Icon, primary }) => (
            <Link
              key={to}
              to={to}
              className={cn(
                "flex flex-col items-center gap-1 pt-2 text-[11px] font-semibold",
                active(to) ? "text-primary" : "text-muted-foreground",
              )}
            >
              {primary ? (
                <span className="-mt-5 grid size-12 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-background">
                  <Icon className="size-6" />
                </span>
              ) : (
                <Icon className="size-5" />
              )}
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
