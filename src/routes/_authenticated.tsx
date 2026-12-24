import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppShell } from "@/components/app/AppShell";
import { ReminderAlarms } from "@/components/app/ReminderAlarms";
import { useCurrentUser } from "@/hooks/use-data";
import { authService } from "@/services/auth";
import { apiEnabled } from "@/lib/api";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  component: AuthLayout,
});

function AuthLayout() {
  const user = useCurrentUser();
  const nav = useNavigate();
  const [state, setState] = useState<"loading" | "ready" | "offline">("loading");
  const running = useRef(false);

  const restore = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setState("loading");
    const result = apiEnabled ? await authService.restoreSession() : "ok";
    running.current = false;
    setState(result === "offline" ? "offline" : "ready");
  }, []);

  useEffect(() => {
    void restore();
  }, [restore]);

  // Carry on by itself as soon as the phone is back online.
  useEffect(() => {
    if (state !== "offline") return;
    window.addEventListener("online", restore);
    return () => window.removeEventListener("online", restore);
  }, [state, restore]);

  useEffect(() => {
    if (state === "ready" && !user) nav({ to: "/login" });
  }, [state, user, nav]);

  if (state === "offline") {
    return (
      <div className="grid min-h-screen place-items-center px-6" role="alert">
        <div className="max-w-sm text-center">
          <WifiOff className="mx-auto size-8 text-muted-foreground" />
          <h1 className="mt-4 font-display text-xl font-semibold">Can’t connect right now</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            You’re still signed in. Check your internet and try again.
          </p>
          <Button className="mt-5 h-11" onClick={() => void restore()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }
  if (state === "loading" || !user) {
    return (
      <div className="grid min-h-screen place-items-center">
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    );
  }
  return (
    <AppShell>
      <ReminderAlarms />
      <Outlet />
    </AppShell>
  );
}
