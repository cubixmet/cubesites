/** Register service worker + notification helpers (no Firebase). */

let registration: ServiceWorkerRegistration | null = null;

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    return registration;
  } catch (e) {
    console.warn("SW registration failed", e);
    return null;
  }
}

export async function ensureNotificationPermission(): Promise<NotificationPermission> {
  if (typeof window === "undefined" || !("Notification" in window)) return "denied";
  if (Notification.permission === "granted" || Notification.permission === "denied") {
    return Notification.permission;
  }
  return Notification.requestPermission();
}

export async function showReminderNotification(opts: {
  id: string;
  title: string;
  body?: string;
}): Promise<boolean> {
  const perm = await ensureNotificationPermission();
  if (perm !== "granted") return false;

  const payload = {
    type: "SHOW_NOTIFICATION" as const,
    title: opts.title,
    body: opts.body || "Reminder from CuboSites",
    tag: `reminder-${opts.id}`,
    url: "/reminders",
  };

  const reg = registration || (await navigator.serviceWorker.getRegistration());
  if (reg?.active) {
    reg.active.postMessage(payload);
    return true;
  }
  // Fallback when SW not active yet
  new Notification(payload.title, {
    body: payload.body,
    tag: payload.tag,
    icon: "/icons.ico/android-chrome-192x192.png",
  });
  return true;
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    // iOS Safari
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

/* ------------------------------------------------------------------ */
/* Install state — one tiny store shared by the header button + popup. */
/* ------------------------------------------------------------------ */

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type InstallState = {
  /** Show install UI at all (not installed, and this browser can install). */
  visible: boolean;
  /** "prompt" = native one-tap install; "ios" = manual Share → Add to Home Screen. */
  mode: "prompt" | "ios" | "none";
  installed: boolean;
};

const INSTALLED_KEY = "cubosites.pwa.installed";
const SERVER_STATE: InstallState = { visible: false, mode: "none", installed: false };

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
let state: InstallState = SERVER_STATE;

const isIos = () => {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return (
    /iPhone|iPad|iPod/.test(ua) ||
    // iPadOS reports as a Mac but has touch
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
};

function compute(): InstallState {
  if (typeof window === "undefined") return SERVER_STATE;
  const standalone = isStandalonePwa();
  let flagged = false;
  try {
    flagged = localStorage.getItem(INSTALLED_KEY) === "1";
  } catch {
    /* private mode */
  }
  const installed = standalone || flagged;
  const mode: InstallState["mode"] = deferred ? "prompt" : isIos() && !standalone ? "ios" : "none";
  return { installed, mode, visible: !installed && mode !== "none" };
}

function refresh() {
  const next = compute();
  if (
    next.visible !== state.visible ||
    next.mode !== state.mode ||
    next.installed !== state.installed
  ) {
    state = next;
    listeners.forEach((l) => l());
  }
}

if (typeof window !== "undefined") {
  state = compute();
  // Registered at import time so an early `beforeinstallprompt` is never missed.
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // we show our own button / popup
    deferred = e as BeforeInstallPromptEvent;
    // The browser only fires this when the app is NOT installed → clear any stale flag.
    try {
      localStorage.removeItem(INSTALLED_KEY);
    } catch {
      /* ignore */
    }
    refresh();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    try {
      localStorage.setItem(INSTALLED_KEY, "1");
    } catch {
      /* ignore */
    }
    refresh();
  });
  window.matchMedia("(display-mode: standalone)").addEventListener?.("change", refresh);
}

export const installStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  getSnapshot: () => state,
  getServerSnapshot: () => SERVER_STATE,
};

/** Shows the browser's native install dialog. Returns true if the user accepted. */
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const evt = deferred;
  deferred = null; // the event can only be used once
  await evt.prompt();
  const { outcome } = await evt.userChoice;
  if (outcome === "accepted") {
    try {
      localStorage.setItem(INSTALLED_KEY, "1");
    } catch {
      /* ignore */
    }
  }
  refresh();
  return outcome === "accepted";
}

export const OPEN_INSTALL_POPUP_EVENT = "cubosites:open-install-popup";
