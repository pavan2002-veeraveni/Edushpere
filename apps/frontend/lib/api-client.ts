import { ApiEnvelope } from "@/types/api";

export function resolveApiBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL;
  }
  if (
    typeof window !== "undefined" &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1"
  ) {
    return "/api/v1";
  }
  return "http://localhost:4000/api/v1";
}

const API_BASE_URL = resolveApiBaseUrl();

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let inMemoryAccessToken: string | null = null;
let inMemoryRefreshToken: string | null = null;
let refreshPromise: Promise<boolean> | null = null;

export function setSessionTokens(accessToken: string | null, refreshToken?: string | null) {
  inMemoryAccessToken = accessToken;
  if (refreshToken !== undefined) {
    inMemoryRefreshToken = refreshToken;
  }
  if (typeof window !== "undefined") {
    if (accessToken) {
      window.sessionStorage.setItem("edusphere_access_token", accessToken);
    } else {
      window.sessionStorage.removeItem("edusphere_access_token");
    }
    if (refreshToken) {
      window.sessionStorage.setItem("edusphere_refresh_token", refreshToken);
    } else if (refreshToken === null) {
      window.sessionStorage.removeItem("edusphere_refresh_token");
    }
  }
}

export function getAccessToken(): string | null {
  if (inMemoryAccessToken) return inMemoryAccessToken;
  if (typeof window !== "undefined") {
    inMemoryAccessToken = window.sessionStorage.getItem("edusphere_access_token");
  }
  return inMemoryAccessToken;
}

function getCookieValue(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(^| )${name}=([^;]+)`));
  return match?.[2] ? decodeURIComponent(match[2]) : null;
}

async function tryRefreshSession(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const refreshToken =
        inMemoryRefreshToken ??
        (typeof window !== "undefined" ? window.sessionStorage.getItem("edusphere_refresh_token") : null);
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(refreshToken ? { refreshToken } : {})
      });
      if (!res.ok) {
        setSessionTokens(null, null);
        return false;
      }
      const json = (await res.json()) as ApiEnvelope<{ accessToken: string; refreshToken: string }>;
      setSessionTokens(json.data.accessToken, json.data.refreshToken);
      return true;
    } catch {
      setSessionTokens(null, null);
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { skipAuthRefresh?: boolean } = {}
): Promise<ApiEnvelope<T>> {
  const { skipAuthRefresh, headers, body, ...rest } = options;
  const token = getAccessToken();
  const csrf = getCookieValue("edusphere_csrf");
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;

  const mergedHeaders = new Headers(headers);
  if (!isFormData && !mergedHeaders.has("Content-Type")) {
    mergedHeaders.set("Content-Type", "application/json");
  }
  if (token) {
    mergedHeaders.set("Authorization", `Bearer ${token}`);
  }
  if (csrf && ["POST", "PUT", "PATCH", "DELETE"].includes((rest.method ?? "GET").toUpperCase())) {
    mergedHeaders.set("X-CSRF-Token", csrf);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    body,
    credentials: "include",
    headers: mergedHeaders
  });

  if (response.status === 401 && !skipAuthRefresh && !path.startsWith("/auth/")) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return apiRequest<T>(path, { ...options, skipAuthRefresh: true });
    }
  }

  const json = await response.json().catch(() => null);
  if (!response.ok) {
    const errObj = json?.error ?? {};
    throw new ApiError(
      response.status,
      errObj.code ?? "API_ERROR",
      errObj.message ?? `Request failed (${response.status})`,
      errObj.details
    );
  }

  return json as ApiEnvelope<T>;
}

export const apiClient = {
  get: <T>(path: string) => apiRequest<T>(path, { method: "GET" }),
  post: <T>(path: string, body?: unknown) =>
    apiRequest<T>(path, {
      method: "POST",
      body: body instanceof FormData ? body : JSON.stringify(body ?? {})
    }),
  patch: <T>(path: string, body?: unknown) =>
    apiRequest<T>(path, {
      method: "PATCH",
      body: JSON.stringify(body ?? {})
    }),
  put: <T>(path: string, body?: unknown) =>
    apiRequest<T>(path, {
      method: "PUT",
      body: JSON.stringify(body ?? {})
    }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: "DELETE" })
};
