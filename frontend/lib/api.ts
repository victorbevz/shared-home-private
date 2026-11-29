import { createClient } from "@/lib/supabase/client";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

// Cache stable identity data per user; never store other private responses.
const cacheableGetPaths = new Set(["/homes", "/profile"]);
const responseCache = new Map<string, unknown>();

export function clearApiCache(): void {
  responseCache.clear();
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session || (session.expires_at ?? 0) * 1000 <= Date.now()) {
    throw new ApiError(401, "Authentication required.", "unauthorized");
  }

  const cacheKey = method === "GET" && !init.body && cacheableGetPaths.has(path)
    ? `${session.user.id}:${path}`
    : null;
  if (cacheKey && responseCache.has(cacheKey)) return responseCache.get(cacheKey) as T;

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${session.access_token}`);
  if (init.body) headers.set("Content-Type", "application/json");

  const response = await fetch(`/api/v1${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });

  if (!response.ok) {
    let message = "Request failed.";
    let code: string | undefined;
    try {
      const payload = (await response.json()) as {
        error?: { code?: string; message?: string };
      };
      message = payload.error?.message ?? message;
      code = payload.error?.code;
    } catch {
      // Keep the generic message when the API did not return JSON.
    }
    throw new ApiError(response.status, message, code);
  }

  if (response.status === 204) return undefined as T;
  const payload = (await response.json()) as T;
  if (cacheKey) responseCache.set(cacheKey, payload);
  return payload;
}

export function jsonBody(value: unknown): string {
  return JSON.stringify(value);
}
