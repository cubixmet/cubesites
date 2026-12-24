import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Share, SquarePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  installStore,
  OPEN_INSTALL_POPUP_EVENT,
  promptInstall,
  registerServiceWorker,
} from "@/lib/pwa";

const SHOWN_KEY = "cubosites.pwa.popup.shown"; // sessionStorage → once per app opening
const POPUP_DELAY_MS = 4000;

export function useInstallState() {
  return useSyncExternalStore(
    installStore.subscribe,
    installStore.getSnapshot,
    installStore.getServerSnapshot,
  );
}

/** Small button that stays visible until the app is installed. */
export function PwaInstallButton({ className }: { className?: string }) {
  const s = useInstallState();
  if (!s.visible) return null;
  const onClick = async () => {
    if (s.mode === "prompt") await promptInstall();
    else window.dispatchEvent(new Event(OPEN_INSTALL_POPUP_EVENT)); // iOS: show the steps
  };
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={onClick}
      className={className}
      aria-label="Install CuboSites app"
    >
      <Download className="size-4" />
      <span>Install app</span>
    </Button>
  );
}

/**
 * Non-blocking card shown once on every new opening of the site until the app is installed.
 * Closes with the X, "Not now" or Escape — and simply comes back on the next opening.
 */
export function PwaInstallPopup() {
  const s = useInstallState();
  const [open, setOpen] = useState(false);

  // Make sure the service worker is registered on every page (needed for installability).
  useEffect(() => {
    void registerServiceWorker();
  }, []);

  // Auto-open: once per session, shortly after load.
  useEffect(() => {
    if (!s.visible) {
      setOpen(false);
      return;
    }
    let already = false;
    try {
      already = sessionStorage.getItem(SHOWN_KEY) === "1";
    } catch {
      /* ignore */
    }
    if (already) return;
    const t = window.setTimeout(() => {
      try {
        sessionStorage.setItem(SHOWN_KEY, "1");
      } catch {
        /* ignore */
      }
      setOpen(true);
    }, POPUP_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [s.visible]);

  // Manual open (header button on iOS).
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_INSTALL_POPUP_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_INSTALL_POPUP_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open || !s.visible) return null;

  return (
    <div
      role="dialog"
      aria-label="Install CuboSites"
      className="fixed inset-x-3 bottom-20 z-50 mx-auto max-w-sm rounded-2xl border bg-card p-4 shadow-xl animate-in fade-in slide-in-from-bottom-4 md:inset-x-auto md:bottom-6 md:right-6 md:mx-0"
    >
      <button
        type="button"
        aria-label="Close"
        onClick={() => setOpen(false)}
        className="absolute right-2 top-2 rounded-full p-2 text-muted-foreground hover:bg-muted"
      >
        <X className="size-4" />
      </button>
      <div className="flex items-start gap-3 pr-6">
        <img
          src="/icons.ico/android-chrome-192x192.png"
          alt=""
          width={48}
          height={48}
          className="size-12 shrink-0 rounded-xl border bg-white"
        />
        <div className="min-w-0">
          <p className="font-semibold">Install CuboSites</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Opens like an app from your home screen, loads faster and can ring your reminders.
          </p>
        </div>
      </div>

      {s.mode === "ios" && (
        <ol className="mt-3 space-y-1.5 rounded-lg bg-muted/60 p-3 text-xs">
          <li className="flex items-center gap-2">
            1. Tap <Share className="size-4 text-primary" /> Share in Safari
          </li>
          <li className="flex items-center gap-2">
            2. Choose <SquarePlus className="size-4 text-primary" /> Add to Home Screen
          </li>
        </ol>
      )}

      <div className="mt-3 flex items-center gap-2">
        {s.mode === "prompt" && (
          <Button
            size="sm"
            onClick={async () => {
              const ok = await promptInstall();
              if (ok) setOpen(false);
            }}
          >
            <Download className="size-4" /> Install app
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Not now
        </Button>
      </div>
    </div>
  );
}
