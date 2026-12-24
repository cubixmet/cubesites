import { beforeEach, describe, expect, it, vi } from "vitest";

const TOKENS = "cubesites.api.tokens";
const SESSION = "cubosites.session";
const ME = {
  user: { id: "u1", name: "Test", role: "owner", active: true, permissions: {} },
  workspace: { id: "w1", business_name: "Test Builders" },
};

type Reply = { status: number; body?: unknown } | "network" | "html";
let replies: (path: string) => Reply;
let calls: string[];

/** Fresh modules each time = the app being opened again. */
async function openApp() {
  vi.resetModules();
  return (await import("./auth")).authService;
}
const signedIn = () => Boolean(localStorage.getItem(TOKENS) && localStorage.getItem(SESSION));

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", "http://api.test");
  localStorage.setItem(TOKENS, JSON.stringify({ access: "a", refresh: "r" }));
  localStorage.setItem(SESSION, JSON.stringify({ userId: "u1", startedAt: "2026-01-01" }));
  calls = [];
  vi.stubGlobal("fetch", async (url: string) => {
    const path = url.replace("http://api.test", "");
    calls.push(path);
    const r = replies(path);
    if (r === "network") throw new TypeError("Failed to fetch");
    if (r === "html") return new Response("<html>Wi-Fi login</html>", { status: 200 });
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status });
  });
});

const ok = (path: string): Reply => {
  if (path.includes("/refresh/")) return { status: 200, body: { access: "a2", refresh: "r2" } };
  if (path.includes("/auth/me/")) return { status: 200, body: ME };
  return { status: 200, body: [] };
};

describe("opening the app with a saved login", () => {
  it("restores the user", async () => {
    replies = ok;
    const auth = await openApp();
    expect(auth.hasSavedSession()).toBe(true);
    expect(await auth.restoreSession()).toBe("ok");
    expect(auth.currentUser()?.id).toBe("u1");
  });

  it.each<[string, Reply]>([
    ["no internet", "network"],
    ["server error", { status: 502 }],
    ["busy server", { status: 429 }],
    ["Wi-Fi sign-in page", "html"],
  ])("stays signed in on %s, then recovers", async (_name, bad) => {
    replies = () => bad;
    const auth = await openApp();
    expect(await auth.restoreSession()).toBe("offline");
    expect(signedIn()).toBe(true);
    replies = ok;
    expect(await auth.restoreSession()).toBe("ok");
  });

  it("stays signed in when the connection drops after the refresh", async () => {
    replies = (p) => (p.includes("/refresh/") ? ok(p) : "network");
    const auth = await openApp();
    expect(await auth.restoreSession()).toBe("offline");
    expect(signedIn()).toBe(true);
  });

  it("does not show empty books when only some data arrives", async () => {
    replies = (p) => (p.includes("/entries/") ? "network" : ok(p));
    const auth = await openApp();
    expect(await auth.restoreSession()).toBe("offline");
    expect(signedIn()).toBe(true);
  });

  it("still opens when a list is not allowed for this person", async () => {
    replies = (p) => (p.includes("/staff/") ? { status: 403 } : ok(p));
    expect(await (await openApp()).restoreSession()).toBe("ok");
  });

  it("one broken feature does not lock anyone out", async () => {
    replies = (p) => (p.includes("/drive/") ? { status: 500 } : ok(p));
    expect(await (await openApp()).restoreSession()).toBe("ok");
  });

  it("signs out when the server rejects the login", async () => {
    replies = () => ({ status: 401 });
    const auth = await openApp();
    expect(await auth.restoreSession()).toBe("signed_out");
    expect(signedIn()).toBe(false);
  });

  it("signs out a disabled user", async () => {
    replies = (p) =>
      p.includes("/auth/me/")
        ? { status: 200, body: { ...ME, user: { ...ME.user, active: false } } }
        : ok(p);
    expect(await (await openApp()).restoreSession()).toBe("signed_out");
  });

  it("does not retry forever when a refreshed login is still refused", async () => {
    replies = (p) => (p.includes("/auth/me/") ? { status: 401 } : ok(p));
    expect(await (await openApp()).restoreSession()).toBe("signed_out");
    expect(calls.length).toBeLessThan(6);
  });
});
