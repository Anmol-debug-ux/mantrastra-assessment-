'use client';

import { getFirebaseAuth } from '@/lib/firebase/client';

export class ApiRequestError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const fbAuth = getFirebaseAuth();
  if (fbAuth?.currentUser) {
    try {
      const token = await fbAuth.currentUser.getIdToken();
      headers.set('Authorization', `Bearer ${token}`);
    } catch {
      // Allow request to proceed; server returns 401 if token unavailable
    }
  }

  const res = await fetch(url, {
    ...options,
    headers,
    cache: 'no-store',
    credentials: 'same-origin',
  });

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // non-JSON response
  }

  if (!res.ok) {
    const obj = (data || {}) as { error?: string; code?: string };
    throw new ApiRequestError(
      res.status,
      obj.error || `Request failed (${res.status})`,
      obj.code
    );
  }

  return data as T;
}
