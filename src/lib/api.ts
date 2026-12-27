import { auth } from './firebase.ts';

let inMemorySessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  codes?: string[];
  reasons?: string[];
  data?: unknown;

  constructor(
    message: string,
    status: number,
    extra?: { code?: string; codes?: string[]; reasons?: string[]; data?: unknown },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = extra?.code;
    this.codes = extra?.codes;
    this.reasons = extra?.reasons;
    this.data = extra?.data;
  }
}

async function resolveBearerToken(): Promise<string | null> {
  if (inMemorySessionToken) {
    return inMemorySessionToken;
  }
  const fbUser = auth.currentUser;
  if (fbUser) {
    try {
      return await fbUser.getIdToken();
    } catch {
      return null;
    }
  }
  return null;
}

export async function apiFetch<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    tokenOverride?: string | null;
  } = {},
): Promise<T> {
  const headers = new Headers();
  const token = options.tokenOverride !== undefined ? options.tokenOverride : await resolveBearerToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const isJson = res.headers.get('content-type')?.includes('application/json');
  const payload = isJson ? await res.json() : null;

  if (!res.ok) {
    const errMsg =
      (payload && typeof payload.error === 'string' && payload.error) ||
      `Request failed (${res.status})`;
    throw new ApiError(errMsg, res.status, {
      code: payload?.code,
      codes: payload?.codes,
      reasons: payload?.reasons,
      data: payload,
    });
  }

  return payload as T;
}
