/**
 * HTTP client for the Django API.
 * Enabled when VITE_API_URL is set (see .env).
 */

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ?? "";

export const apiEnabled = Boolean(BASE);
export const apiBase = BASE;

const TOKEN_KEY = "cubesites.api.tokens";

export type ApiTokens = { access: string; refresh: string };

export function getTokens(): ApiTokens | null {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(localStorage.getItem(TOKEN_KEY) || "null");
  } catch {
    return null;
  }
}

export function setTokens(tokens: ApiTokens | null) {
  if (typeof window === "undefined") return;
  if (tokens) localStorage.setItem(TOKEN_KEY, JSON.stringify(tokens));
  else localStorage.removeItem(TOKEN_KEY);
}

let walletLowHandler: ((wallet: Record<string, unknown>) => void) | null = null;
/** Registered by the data layer so a blocked create (402) can raise the recharge banner. */
export function setWalletLowHandler(fn: (wallet: Record<string, unknown>) => void) {
  walletLowHandler = fn;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  errors?: unknown;
  data?: Record<string, unknown>;
  constructor(
    status: number,
    detail: string,
    code?: string,
    errors?: unknown,
    data?: Record<string, unknown>,
  ) {
    super(typeof detail === "string" ? detail : "Request failed");
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.data = data;
  }
}

function detailMessage(data: unknown, fallback: string): string {
  if (!data || typeof data !== "object") return fallback;
  const d = data as Record<string, unknown>;
  if (typeof d.detail === "string") return d.detail;
  if (Array.isArray(d.detail)) return String(d.detail[0] ?? fallback);
  if (d.errors && typeof d.errors === "object") {
    const first = Object.values(d.errors as Record<string, unknown>)[0];
    if (Array.isArray(first)) return String(first[0]);
    if (typeof first === "string") return first;
  }
  return fallback;
}

export async function apiFetch<T = unknown>(
  path: string,
  init: RequestInit & {
    json?: unknown;
    auth?: boolean;
    formData?: FormData;
    /** Internal: set on the one retry after a token refresh. */
    retried?: boolean;
  } = {},
): Promise<T> {
  if (!BASE) throw new ApiError(0, "VITE_API_URL is not set");
  const headers = new Headers(init.headers);
  if (init.json !== undefined) headers.set("Content-Type", "application/json");
  if (init.auth !== false) {
    const t = getTokens();
    if (t?.access) headers.set("Authorization", `Bearer ${t.access}`);
  }
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
    body: init.formData ?? (init.json !== undefined ? JSON.stringify(init.json) : init.body),
  });

  if (res.status === 401 && init.auth !== false) {
    const refreshed = init.retried ? "rejected" : await tryRefresh();
    if (refreshed === "ok") {
      return apiFetch(path, { ...init, auth: true, retried: true });
    }
    if (refreshed === "unreachable") {
      // Not a rejected login: keep the tokens so the person stays signed in.
      throw new ApiError(0, "Can't reach CuboSites. Check your internet and try again.", "offline");
    }
    setTokens(null);
  }

  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const body = data && typeof data === "object" ? (data as Record<string, unknown>) : undefined;
    if (res.status === 402 && body?.code === "wallet_low" && body.wallet) {
      walletLowHandler?.(body.wallet as Record<string, unknown>);
    }
    throw new ApiError(
      res.status,
      detailMessage(data, res.statusText),
      typeof body?.code === "string" ? body.code : undefined,
      body?.errors,
      body,
    );
  }
  return data as T;
}

/** "rejected" = the server refused this login. "unreachable" = no internet or a server problem. */
export type RefreshResult = "ok" | "rejected" | "unreachable";

let refreshInFlight: Promise<RefreshResult> | null = null;

/** Refresh access (and rotated refresh) tokens. Safe to call on app resume. */
export function tryRefresh(): Promise<RefreshResult> {
  if (!refreshInFlight) {
    refreshInFlight = doRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function doRefresh(): Promise<RefreshResult> {
  const t = getTokens();
  if (!t?.refresh) return "rejected";
  try {
    const res = await fetch(`${BASE}/api/auth/refresh/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh: t.refresh }),
    });
    if (res.status === 400 || res.status === 401) return "rejected";
    if (!res.ok) return "unreachable";
    const data = (await res.json()) as { access?: string; refresh?: string };
    // e.g. a Wi-Fi sign-in page answering instead of our server
    if (!data?.access) return "unreachable";
    setTokens({
      access: data.access,
      refresh: data.refresh || t.refresh,
    });
    return "ok";
  } catch {
    return "unreachable";
  }
}
