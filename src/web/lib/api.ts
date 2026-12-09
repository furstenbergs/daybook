import type { ApiError } from '../../shared/api';

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** JSON fetch against /api. An expired Access session shows up as a redirect: reload to sign in. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    redirect: 'manual',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', ...init.headers },
  });
  if (res.type === 'opaqueredirect') {
    window.location.reload();
    throw new ApiRequestError(401, 'reauth', 'Session expired');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiError | null;
    throw new ApiRequestError(
      res.status,
      body?.error.code ?? 'http_error',
      body?.error.message ?? res.statusText,
    );
  }
  if (res.status === 204) return null as T;
  return (await res.json()) as T;
}
